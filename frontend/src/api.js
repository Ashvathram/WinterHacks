// Data layer. Talks to the AWS API (API Gateway -> Lambda -> DynamoDB / Bedrock / SNS)
// when VITE_API_URL is set; otherwise runs in demo mode on bundled sample data so the
// site still works as a static deploy.
import seed from './data/centers.json';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const isLive = Boolean(API);

const LS_KEY = 'warmroute-demo-centers-v2';

function demoCenters() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY));
    if (Array.isArray(saved)) return saved;
  } catch { /* ignore */ }
  // minutesAgo in the sample data lets the demo show both fresh and stale counts
  return seed.map(({ minutesAgo = 0, ...c }) => ({
    ...c, updatedAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
  }));
}

async function req(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export async function getCenters() {
  if (!isLive) return demoCenters();
  const { centers } = await req('/centers');
  return centers;
}

export async function updateCenter(id, available, staffKey) {
  if (!isLive) {
    const list = demoCenters().map((c) =>
      c.id === id ? { ...c, available, updatedAt: new Date().toISOString() } : c);
    localStorage.setItem(LS_KEY, JSON.stringify(list));
    return list.find((c) => c.id === id);
  }
  const { center } = await req(`/centers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'x-staff-key': staffKey },
    body: JSON.stringify({ available }),
  });
  return center;
}

export async function ask(question, context) {
  if (!isLive) return { answer: null, picks: [] }; // caller falls back to local matching
  return req('/ask', { method: 'POST', body: JSON.stringify({ question, ...context }) });
}

export async function subscribe(email) {
  if (!isLive) return { message: 'Demo mode: connect the AWS backend to send real alerts.' };
  return req('/subscribe', { method: 'POST', body: JSON.stringify({ email }) });
}

// Current conditions from Open-Meteo (free, no key).
export async function getWeather(lat, lng) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    '&current=temperature_2m,apparent_temperature,weather_code&temperature_unit=celsius';
  const res = await fetch(url);
  if (!res.ok) throw new Error('weather unavailable');
  const { current } = await res.json();
  return { temp: current.temperature_2m, feels: current.apparent_temperature, code: current.weather_code };
}
