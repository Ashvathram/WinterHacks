// Pure helpers: open-hours, distance, filtering and a keyword fallback for "Ask".

export const TYPE_LABEL = {
  warming_center: 'Warming center',
  shelter: 'Shelter',
  day_center: 'Day center',
  meal: 'Hot meals',
};

export const AMENITY_LABEL = {
  overnight: 'overnight',
  pets: 'pets ok',
  accessible: 'step-free',
  meals: 'hot meals',
  charging: 'charging',
  showers: 'showers',
  family: 'families',
};

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function is247(c) {
  return c.open === '00:00' && c.close === '23:59';
}

export const CITY_TZ = 'America/Los_Angeles';

// Minutes since midnight in the city's time zone, so "open now" is right for any viewer.
export function cityMinutes(date = new Date()) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', {
    timeZone: CITY_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date).split(':').map(Number);
  return h * 60 + m;
}

export function isOpen(c, date = new Date()) {
  if (is247(c)) return true;
  const now = cityMinutes(date);
  const o = toMin(c.open);
  const cl = toMin(c.close);
  return o <= cl ? now >= o && now < cl : now >= o || now < cl; // handles overnight hours
}

export function hoursText(c) {
  if (is247(c)) return 'Open 24/7';
  const fmt = (t) => {
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    const hh = h % 12 || 12;
    return m ? `${hh}:${String(m).padStart(2, '0')}${ap}` : `${hh}${ap}`;
  };
  return `${fmt(c.open)} – ${fmt(c.close)}`;
}

export function status(c, date) {
  if (!isOpen(c, date)) return 'closed';
  if (c.available <= 0) return 'full';
  if (c.available / c.capacity < 0.15) return 'low';
  return 'space';
}

export function distanceKm(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- who can stay ----------
export const WHO_LABEL = {
  all: 'adults, any gender',
  men: 'men only',
  women: 'women & non-binary',
  youth: 'youth 18–24',
  families: 'families with kids',
};
export const ACCESS_LABEL = { no_id: 'no ID needed', low_barrier: 'no sobriety rule' };

// Can someone in this group stay here?
export function welcomes(c, group) {
  const who = c.who || ['all'];
  if (group === 'families') return who.includes('families') || c.amenities.includes('family');
  if (group === 'youth') return who.includes('youth') || who.includes('all');
  return who.includes(group) || who.includes('all'); // men / women
}

// ---------- freshness ----------
export const STALE_MIN = 120; // counts older than 2 hours are flagged

export function minutesSince(iso, now = Date.now()) {
  return iso ? Math.max(0, Math.round((now - new Date(iso)) / 60000)) : Infinity;
}
export function isStale(c, now) {
  return minutesSince(c.updatedAt, now) > STALE_MIN;
}

const GROUP_FILTERS = ['men', 'women', 'families', 'youth'];

export function applyFilters(centers, filters, date) {
  return centers.filter((c) => {
    if (filters.has('openNow') && !isOpen(c, date)) return false;
    if (filters.has('hasSpace') && (c.available <= 0 || isStale(c, date))) return false;
    for (const a of ['overnight', 'pets', 'accessible', 'meals']) {
      if (filters.has(a) && !c.amenities.includes(a)) return false;
    }
    for (const g of GROUP_FILTERS) {
      if (filters.has(g) && !welcomes(c, g)) return false;
    }
    for (const a of ['no_id', 'low_barrier']) {
      if (filters.has(a) && !(c.access || []).includes(a)) return false;
    }
    return true;
  });
}

// Offline fallback when the Bedrock endpoint isn't reachable: match keywords to
// amenities and eligibility, prefer open sites with fresh counts and space, then nearest.
const KEYWORDS = {
  pets: ['dog', 'dogs', 'pet', 'pets', 'cat', 'cats', 'animal'],
  overnight: ['night', 'overnight', 'sleep', 'bed', 'tonight', 'all night', '24'],
  accessible: ['wheelchair', 'accessible', 'disab', 'mobility'],
  meals: ['food', 'eat', 'meal', 'hungry', 'dinner', 'lunch'],
  showers: ['shower', 'wash', 'clean'],
  charging: ['charge', 'charging', 'phone', 'battery'],
};
const GROUP_WORDS = {
  families: ['kid', 'kids', 'child', 'children', 'family', 'baby', 'son', 'daughter'],
  women: ['woman', 'women', 'female', 'girl', 'mom', 'mother', 'non-binary', 'nonbinary'],
  men: [' man ', ' men', 'male', 'guy', 'dad', 'father'],
  youth: ['youth', 'young', 'teen', 'aged out', 'foster'],
};
const ACCESS_WORDS = {
  no_id: ['no id', 'lost my id', 'without id', "don't have id", 'dont have id', 'no ids', 'stolen id'],
  low_barrier: ['drunk', 'drinking', 'high', 'sober', 'using', 'alcohol', 'drugs'],
};
const hits = (q, table) => Object.entries(table)
  .filter(([, words]) => words.some((w) => q.includes(w))).map(([k]) => k);

export function localAsk(question, centers, origin, date) {
  const q = ` ${question.toLowerCase()} `;
  const wants = hits(q, KEYWORDS);
  const groups = hits(q, GROUP_WORDS);
  const access = hits(q, ACCESS_WORDS);
  const now = date ? date.getTime() : Date.now();
  const scored = centers
    .filter((c) => groups.every((g) => welcomes(c, g)))
    .filter((c) => access.every((a) => (c.access || []).includes(a)))
    .map((c) => {
      let score = 0;
      if (isOpen(c, date)) score += 5;
      if (c.available > 0) score += isStale(c, now) ? 1 : 4;
      score += wants.filter((w) => c.amenities.includes(w)).length * 3;
      score -= distanceKm(origin, c) * 0.5;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.c);
  const top = scored[0];
  if (!top) {
    return { answer: 'No site in the list fits all of that. Call 211 and they can check options outside this map.', picks: [] };
  }
  const matched = [
    ...wants.filter((w) => top.amenities.includes(w)).map((w) => AMENITY_LABEL_PLAIN[w]),
    ...groups,
    ...access.map((a) => ACCESS_LABEL[a]),
  ];
  const why = matched.length ? ` (${matched.join(', ')})` : '';
  const mins = minutesSince(top.updatedAt, now);
  const fresh = mins > STALE_MIN
    ? ` That count is ${Math.round(mins / 60)} hours old, so call ${top.phone} first.`
    : ` Call ${top.phone} before you go if you can.`;
  const answer = `Best bet${why}: ${top.name}. It has ${top.available} of ${top.capacity} spaces, ${hoursText(top).toLowerCase()}, about ${distanceKm(origin, top).toFixed(1)} km away.${fresh}`;
  return { answer, picks: scored.map((c) => c.id) };
}

const AMENITY_LABEL_PLAIN = {
  pets: 'takes pets', overnight: 'overnight', accessible: 'step-free',
  meals: 'hot meals', showers: 'showers', charging: 'charging',
};
