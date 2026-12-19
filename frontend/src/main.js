import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import * as api from './api.js';
import {
  TYPE_LABEL, AMENITY_LABEL, WHO_LABEL, ACCESS_LABEL, CITY_TZ, hoursText, status, distanceKm,
  applyFilters, localAsk, isStale,
} from './logic.js';

const DOWNTOWN = { lat: 47.6062, lng: -122.3321 };
const COLD_C = 0; // alert threshold (feels-like, °C)

const state = {
  centers: [],
  origin: { ...DOWNTOWN },
  usingLocation: false,
  filters: new Set(['openNow']),
  highlight: new Set(),
  markers: new Map(),
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ---------- Map ----------
const map = L.map('map', { zoomControl: true }).setView([DOWNTOWN.lat, DOWNTOWN.lng], 13);
// OSM tiles, night-shifted with a CSS filter (see .night-tiles) so no tile API key is needed.
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  className: 'night-tiles',
  attribution: '&copy; OpenStreetMap contributors',
}).addTo(map);
let youMarker = null;

const STATUS_TEXT = { space: 'Has space', low: 'Almost full', full: 'Full', closed: 'Closed now' };

function pin(st, stale) {
  return L.divIcon({
    className: '',
    html: `<span class="pin pin-${st}${stale ? ' pin-stale' : ''}"><span></span></span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function directionsUrl(c) {
  const { lat, lng } = state.origin;
  return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${lat}%2C${lng}%3B${c.lat}%2C${c.lng}`;
}

function timeAgo(iso) {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (mins < 1) return 'updated just now';
  if (mins < 60) return `updated ${mins} min ago`;
  return `updated ${Math.round(mins / 60)} h ago`;
}

function cardHtml(c) {
  const st = status(c);
  const stale = isStale(c);
  const km = distanceKm(state.origin, c);
  const pct = Math.round((c.available / c.capacity) * 100);
  const who = (c.who || ['all']).map((w) => WHO_LABEL[w] || w).join(', ');
  const access = (c.access || []).map((a) => ACCESS_LABEL[a]).join(' · ');
  return `
    <div class="card-top st-${st}${stale ? ' is-stale' : ''}">
      <div class="card-id">
        <div class="kicker"><span class="dot"></span>${stale && st !== 'closed' ? 'Count may be out of date' : STATUS_TEXT[st]} · ${TYPE_LABEL[c.type]}</div>
        <h3>${esc(c.name)}</h3>
        <div class="meta">${km.toFixed(1)} km · ${hoursText(c)}</div>
      </div>
      <div class="count" aria-label="${c.available} of ${c.capacity} spaces">
        <strong>${c.available}</strong><span>/${c.capacity}</span>
      </div>
    </div>
    <div class="bar${stale ? ' bar-stale' : ''}"><span class="bar-fill bar-${st}" style="width:${Math.max(pct, 2)}%"></span></div>
    <div class="who"><span class="who-k">Who</span> ${esc(who)}${access ? ` <span class="who-a">· ${access}</span>` : ''}</div>
    <div class="amen">${c.amenities.map((a) => `<span>${AMENITY_LABEL[a] || a}</span>`).join('')}</div>
    <div class="actions">
      <a href="${directionsUrl(c)}" target="_blank" rel="noopener">Directions →</a>
      <a href="tel:${c.phone.replace(/[^\d+]/g, '')}">${esc(c.phone)}</a>
      <span class="stamp${stale ? ' stamp-stale' : ''}">${stale ? `⚠ ${timeAgo(c.updatedAt)} · call first` : timeAgo(c.updatedAt)}</span>
    </div>`;
}

function render() {
  const now = new Date();
  const visible = applyFilters(state.centers, state.filters, now)
    .sort((a, b) => {
      const picks = [...state.highlight]; // keep the AI's ranking order
      const ha = picks.includes(a.id) ? picks.indexOf(a.id) : 99;
      const hb = picks.includes(b.id) ? picks.indexOf(b.id) : 99;
      if (ha !== hb) return ha - hb;
      const rank = { space: 0, low: 1, full: 2, closed: 3 };
      // a stale "has space" ranks below a fresh one, since it may not be true any more
      const ra = rank[status(a, now)] + (isStale(a, now) ? 0.5 : 0);
      const rb = rank[status(b, now)] + (isStale(b, now) ? 0.5 : 0);
      if (ra !== rb) return ra - rb;
      return distanceKm(state.origin, a) - distanceKm(state.origin, b);
    });

  $('#count').textContent = `${visible.length} place${visible.length === 1 ? '' : 's'}`;
  const list = $('#list');
  list.innerHTML = visible.length
    ? ''
    : '<li class="empty">Nothing matches these filters. Try turning a few filters off, or call 211.</li>';
  for (const c of visible) {
    const li = document.createElement('li');
    li.className = `card${state.highlight.has(c.id) ? ' picked' : ''}`;
    li.innerHTML = cardHtml(c);
    li.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      map.flyTo([c.lat, c.lng], 15, { duration: 0.6 });
      state.markers.get(c.id)?.openPopup();
    });
    list.appendChild(li);
  }

  // markers
  for (const m of state.markers.values()) m.remove();
  state.markers.clear();
  for (const c of visible) {
    const m = L.marker([c.lat, c.lng], { icon: pin(status(c, now), isStale(c, now)), title: c.name })
      .bindPopup(`<div class="popup">${cardHtml(c)}</div>`, { maxWidth: 300 })
      .addTo(map);
    state.markers.set(c.id, m);
  }
}

// ---------- Weather + cold banner ----------
async function loadWeather() {
  const el = $('#weather');
  try {
    const w = await api.getWeather(DOWNTOWN.lat, DOWNTOWN.lng);
    const t = new Date().toLocaleTimeString('en-US', { timeZone: CITY_TZ, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
    el.innerHTML = `<span class="temp">${Math.round(w.temp)}°</span><span class="wx-meta">feels ${Math.round(w.feels)}°C<br />${t}</span>`;
    const banner = $('#alert-banner');
    if (w.feels <= COLD_C) {
      const open = state.centers.filter((c) => status(c) === 'space' || status(c) === 'low');
      banner.innerHTML = `<strong>Freezing tonight (feels ${Math.round(w.feels)}°C).</strong> ${open.length} warm places have space right now.`;
      banner.hidden = false;
    } else if (w.feels <= 5) {
      banner.innerHTML = `<strong>Cold out (feels ${Math.round(w.feels)}°C).</strong> Warming centers are open below.`;
      banner.className = 'alert-banner mild';
      banner.hidden = false;
    }
  } catch {
    el.textContent = 'Weather unavailable';
  }
}

// ---------- Ask (Bedrock) ----------
$('#ask-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#ask-input').value.trim();
  if (!q) return;
  const out = $('#ask-answer');
  out.hidden = false;
  out.textContent = 'Thinking…';
  const now = new Date();
  let res;
  try {
    res = await api.ask(q, { lat: state.origin.lat, lng: state.origin.lng, localTime: now.toString() });
  } catch (err) {
    res = { answer: null };
  }
  if (!res.answer) res = localAsk(q, state.centers, state.origin, now);
  out.textContent = res.answer;
  state.highlight = new Set(res.picks || []);
  // make sure picks are visible even if filters would hide them
  if (state.highlight.size) {
    state.filters.clear();
    document.querySelectorAll('.filters input').forEach((i) => { i.checked = false; });
  }
  render();
  const first = state.centers.find((c) => c.id === (res.picks || [])[0]);
  if (first) map.flyTo([first.lat, first.lng], 15, { duration: 0.6 });
});

// ---------- Filters + location ----------
document.querySelectorAll('.filters input').forEach((input) => {
  input.addEventListener('change', () => {
    if (input.checked) state.filters.add(input.value); else state.filters.delete(input.value);
    render();
  });
});

$('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  $('#locate').textContent = 'Locating…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      // if far outside the demo city, keep downtown so the demo still makes sense
      if (distanceKm(state.origin, DOWNTOWN) > 50) {
        state.origin = { ...DOWNTOWN };
        $('#locate').textContent = 'Outside demo area: using downtown';
      } else {
        $('#locate').textContent = 'Using your location';
        youMarker?.remove();
        youMarker = L.circleMarker([state.origin.lat, state.origin.lng], {
          radius: 7, color: '#0d0f12', weight: 3, fillColor: '#9fd8ff', fillOpacity: 1,
        }).addTo(map).bindTooltip('You are here');
        map.flyTo([state.origin.lat, state.origin.lng], 14);
      }
      render();
    },
    () => { $('#locate').textContent = 'Location blocked: using downtown'; },
    { timeout: 8000 },
  );
});

// ---------- Views ----------
function showView(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  if (name === 'find') setTimeout(() => map.invalidateSize(), 0);
  if (name === 'staff') fillStaff();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  history.replaceState(null, '', `#${t.dataset.view}`);
  showView(t.dataset.view);
}));

// ---------- Staff ----------
function fillStaff() {
  const sel = $('#staff-site');
  const keep = sel.value;
  sel.innerHTML = state.centers
    .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  if (keep) sel.value = keep;
  syncStaff();
}
function syncStaff() {
  const c = state.centers.find((x) => x.id === $('#staff-site').value);
  if (!c) return;
  $('#staff-available').value = c.available;
  $('#staff-available').max = c.capacity;
  $('#staff-capacity').textContent = `Capacity ${c.capacity} · ${timeAgo(c.updatedAt)}`;
}
$('#staff-site').addEventListener('change', syncStaff);
document.querySelectorAll('.stepper button').forEach((b) => b.addEventListener('click', () => {
  const input = $('#staff-available');
  const next = Number(input.value || 0) + Number(b.dataset.step);
  input.value = Math.min(Number(input.max) || Infinity, Math.max(0, next));
}));
$('#staff-key').placeholder = api.isLive ? 'Given to site leads' : 'Not needed in demo mode';
$('#staff-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#staff-msg');
  msg.className = 'form-msg';
  msg.textContent = 'Saving…';
  try {
    const id = $('#staff-site').value;
    const updated = await api.updateCenter(id, Number($('#staff-available').value), $('#staff-key').value);
    state.centers = state.centers.map((c) => (c.id === id ? { ...c, ...updated } : c));
    msg.textContent = `Saved. ${updated.available} spaces showing on the map now.`;
    msg.classList.add('ok');
    syncStaff();
    render();
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('err');
  }
});

// ---------- Alerts ----------
$('#alert-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#alert-msg');
  msg.className = 'form-msg';
  msg.textContent = 'Subscribing…';
  try {
    const r = await api.subscribe($('#alert-email').value.trim());
    msg.textContent = r.message;
    msg.classList.add('ok');
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('err');
  }
});

// ---------- Boot ----------
async function boot() {
  $('#mode-badge').textContent = api.isLive ? '' : 'Demo mode: sample data, no AWS backend connected';
  $('#mode-badge').hidden = api.isLive;
  try {
    state.centers = await api.getCenters();
  } catch (err) {
    $('#list').innerHTML = `<li class="empty">Couldn't load places: ${esc(err.message)}</li>`;
    return;
  }
  render();
  loadWeather();
  const start = location.hash.slice(1);
  showView(['find', 'staff', 'alerts'].includes(start) ? start : 'find');
  setInterval(async () => { // keep counts fresh
    try { state.centers = await api.getCenters(); render(); } catch { /* keep last */ }
  }, 60000);
}
boot();
