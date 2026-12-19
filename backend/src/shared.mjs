import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { readFileSync } from 'node:fs';

export const TABLE = process.env.TABLE_NAME;
export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url), 'utf8'));

export const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function parseBody(event) {
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body;
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

// Returns every center; seeds the table with demo data the first time.
export async function allCenters() {
  const out = await ddb.send(new ScanCommand({ TableName: TABLE }));
  if (out.Items && out.Items.length) return out.Items.sort((a, b) => a.id.localeCompare(b.id));
  const items = seed.map(({ minutesAgo = 0, ...c }) => ({
    ...c, updatedAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
  }));
  for (let i = 0; i < items.length; i += 25) {
    await ddb.send(new BatchWriteCommand({
      RequestItems: { [TABLE]: items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })) },
    }));
  }
  return items;
}

// Same open-hours rule as the frontend, evaluated in the city's time zone.
export function isOpenAt(c, date = new Date(), tz = process.env.CITY_TZ || 'America/Los_Angeles') {
  if (c.open === '00:00' && c.close === '23:59') return true;
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(date).split(':').map(Number);
  const now = h * 60 + m;
  const toMin = (t) => t.split(':').map(Number).reduce((hh, mm) => hh * 60 + mm);
  const o = toMin(c.open);
  const cl = toMin(c.close);
  return o <= cl ? now >= o && now < cl : now >= o || now < cl;
}
