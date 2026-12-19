// POST /ask  { question, lat, lng }
// Uses Amazon Bedrock (Converse API) to pick the best 1–3 sites for a plain-language need,
// grounded only in the live availability from DynamoDB.
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { json, parseBody, allCenters, isOpenAt } from './shared.mjs';

const bedrock = new BedrockRuntimeClient({});
const MODEL_ID = process.env.MODEL_ID;

function km(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const SYSTEM = `You are WarmRoute, a calm, practical assistant that helps people in a cold city find a warm place right now.
Use ONLY the sites in the JSON you are given. Never invent sites, phone numbers or services.
Respect who can stay: "who" lists who a site accepts ("all" = adults of any gender, plus "men", "women", "youth" 18-24, "families" with kids) and "access" lists "no_id" (no ID needed) and "low_barrier" (no sobriety requirement). Never suggest a site the person is not eligible for.
Prefer sites that are open now and have spaces available, then those that match the person's needs, then the nearest.
Counts with "countAgeMin" over 120 are out of date: rank them lower, and if you suggest one, say the count is old and tell them to call first.
If nothing fits, say so honestly and suggest the closest alternative. If the message suggests a medical emergency or danger, tell them to call 911 first.
Reply with JSON only, no markdown: {"answer": "<2-3 short, kind sentences naming the best site, its spaces, hours and distance>", "picks": ["<site id>", ...up to 3]}`;

export async function handler(event) {
  const { question, lat, lng } = parseBody(event);
  if (!question || typeof question !== 'string' || question.length > 500) {
    return json(400, { error: 'Ask a question of up to 500 characters.' });
  }
  const origin = {
    lat: Number.isFinite(lat) ? lat : 47.6062,
    lng: Number.isFinite(lng) ? lng : -122.3321,
  };
  const now = new Date();
  const sites = (await allCenters()).map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    openNow: isOpenAt(c, now),
    hours: `${c.open}-${c.close}`,
    spaces: `${c.available}/${c.capacity}`,
    amenities: c.amenities,
    who: c.who || ['all'],
    access: c.access || [],
    countAgeMin: Math.round((now - new Date(c.updatedAt)) / 60000),
    km: Number(km(origin, c).toFixed(1)),
    phone: c.phone,
  }));

  const localTime = now.toLocaleString('en-US', { timeZone: process.env.CITY_TZ || 'America/Los_Angeles' });
  let out;
  try {
    out = await bedrock.send(new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: SYSTEM }],
      messages: [{
        role: 'user',
        content: [{ text: `Local time: ${localTime}\nSites: ${JSON.stringify(sites)}\n\nPerson's need: ${question}` }],
      }],
      inferenceConfig: { maxTokens: 400, temperature: 0.2 },
    }));
  } catch (err) {
    // e.g. model access not enabled yet, or throttling: the frontend falls back to local matching
    console.error('Bedrock call failed', err.name, err.message);
    return json(503, { error: 'AI assistant unavailable right now.', answer: null, picks: [] });
  }

  const text = out.output?.message?.content?.map((p) => p.text || '').join('') || '';
  let parsed;
  try {
    parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    parsed = { answer: text.trim(), picks: [] };
  }
  const ids = new Set(sites.map((s) => s.id));
  return json(200, {
    answer: String(parsed.answer || '').slice(0, 800),
    picks: (parsed.picks || []).filter((id) => ids.has(id)).slice(0, 3),
  });
}
