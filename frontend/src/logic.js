// Pure helpers: open-hours, distance, filtering and a keyword fallback for "Ask".

export const TYPE_LABEL = {
  warming_center: 'Warming center',
  shelter: 'Shelter',
  day_center: 'Day center',
  meal: 'Hot meals',
};

export const AMENITY_LABEL = {
  overnight: '🌙 Overnight',
  pets: '🐾 Pets OK',
  accessible: '♿ Accessible',
  meals: '🍲 Meals',
  charging: '🔌 Charging',
  showers: '🚿 Showers',
  family: '👪 Families',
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

export function applyFilters(centers, filters, date) {
  return centers.filter((c) => {
    if (filters.has('openNow') && !isOpen(c, date)) return false;
    if (filters.has('hasSpace') && c.available <= 0) return false;
    for (const a of ['overnight', 'pets', 'accessible', 'meals', 'family']) {
      if (filters.has(a) && !c.amenities.includes(a)) return false;
    }
    return true;
  });
}

// Offline fallback when the Bedrock endpoint isn't configured: match keywords to
// amenities, prefer open sites with space, then nearest.
const KEYWORDS = {
  pets: ['dog', 'dogs', 'pet', 'pets', 'cat', 'cats', 'animal'],
  overnight: ['night', 'overnight', 'sleep', 'bed', 'tonight', 'all night', '24'],
  accessible: ['wheelchair', 'accessible', 'disab', 'mobility'],
  meals: ['food', 'eat', 'meal', 'hungry', 'dinner', 'lunch'],
  family: ['kid', 'kids', 'child', 'children', 'family', 'baby'],
  showers: ['shower', 'wash', 'clean'],
  charging: ['charge', 'charging', 'phone', 'battery'],
};

export function localAsk(question, centers, origin, date) {
  const q = question.toLowerCase();
  const wants = Object.entries(KEYWORDS)
    .filter(([, words]) => words.some((w) => q.includes(w)))
    .map(([a]) => a);
  const scored = centers
    .map((c) => {
      let score = 0;
      if (isOpen(c, date)) score += 5;
      if (c.available > 0) score += 4;
      score += wants.filter((w) => c.amenities.includes(w)).length * 3;
      score -= distanceKm(origin, c) * 0.5;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.c);
  const need = wants.length ? ` that matches ${wants.join(', ')}` : '';
  const top = scored[0];
  const answer = top
    ? `Best bet${need}: ${top.name}. It has ${top.available} of ${top.capacity} spaces, ${hoursText(top).toLowerCase()}, about ${distanceKm(origin, top).toFixed(1)} km away. Call ${top.phone} before you go if you can.`
    : 'No matching places found.';
  return { answer, picks: scored.map((c) => c.id) };
}
