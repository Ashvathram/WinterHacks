// DEMO ONLY. Stands in for site staff so the public demo keeps fresh-looking counts.
// Every 20 minutes it nudges most sites' counts as if staff had updated them, but never
// touches the sites in FROZEN_IDS, so the demo also shows what stale counts look like.
// Disable with the stack parameter DemoSimulator=false for a real deployment.
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE, allCenters } from './shared.mjs';

const FROZEN = new Set((process.env.FROZEN_IDS || '').split(',').filter(Boolean));

export async function handler() {
  const centers = await allCenters();
  let updated = 0;
  for (const c of centers) {
    if (FROZEN.has(c.id) || Math.random() < 0.3) continue;
    const next = Math.min(c.capacity, Math.max(0, c.available + Math.round((Math.random() - 0.5) * 6)));
    await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { id: c.id },
      UpdateExpression: 'SET available = :a, updatedAt = :t',
      ExpressionAttributeValues: { ':a': next, ':t': new Date().toISOString() },
    }));
    updated += 1;
  }
  return { updated };
}
