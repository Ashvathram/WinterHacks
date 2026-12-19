// GET /centers          -> list all sites with live availability
// PUT /centers/{id}     -> staff update of available spaces (needs x-staff-key)
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE, json, parseBody, allCenters } from './shared.mjs';

export async function handler(event) {
  const method = event.requestContext?.http?.method;

  if (method === 'GET') {
    return json(200, { centers: await allCenters() });
  }

  if (method === 'PUT') {
    const key = event.headers?.['x-staff-key'];
    if (!key || key !== process.env.STAFF_KEY) return json(401, { error: 'Wrong staff key.' });

    const id = event.pathParameters?.id;
    const { available } = parseBody(event);
    if (!Number.isInteger(available) || available < 0) {
      return json(400, { error: 'available must be a whole number 0 or more.' });
    }
    try {
      const out = await ddb.send(new UpdateCommand({
        TableName: TABLE,
        Key: { id },
        UpdateExpression: 'SET available = :a, updatedAt = :t',
        // "capacity" is a DynamoDB reserved word, so it needs a name placeholder.
        ConditionExpression: 'attribute_exists(id) AND #cap >= :a',
        ExpressionAttributeNames: { '#cap': 'capacity' },
        ExpressionAttributeValues: { ':a': available, ':t': new Date().toISOString() },
        ReturnValues: 'ALL_NEW',
      }));
      return json(200, { center: out.Attributes });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return json(400, { error: 'Unknown site, or more spaces than its capacity.' });
      }
      throw err;
    }
  }

  return json(405, { error: 'Method not allowed' });
}
