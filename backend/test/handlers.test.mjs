// Local tests: stub the AWS SDK send() calls so handlers run without an AWS account.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TABLE_NAME = 'Centers';
process.env.STAFF_KEY = 'secret123';
process.env.TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:t';
process.env.MODEL_ID = 'test-model';
process.env.FROZEN_IDS = 'c02,c10';

const { DynamoDBDocumentClient } = await import('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient } = await import('@aws-sdk/client-bedrock-runtime');
const { SNSClient } = await import('@aws-sdk/client-sns');

let table = [];
const sent = [];
DynamoDBDocumentClient.prototype.send = async function (cmd) {
  const name = cmd.constructor.name;
  if (name === 'ScanCommand') return { Items: table };
  if (name === 'BatchWriteCommand') {
    for (const r of Object.values(cmd.input.RequestItems)[0]) table.push(r.PutRequest.Item);
    return {};
  }
  if (name === 'UpdateCommand') {
    const item = table.find((c) => c.id === cmd.input.Key.id);
    const a = cmd.input.ExpressionAttributeValues[':a'];
    if (!item || item.capacity < a) {
      const e = new Error('cond'); e.name = 'ConditionalCheckFailedException'; throw e;
    }
    item.available = a;
    item.updatedAt = cmd.input.ExpressionAttributeValues[':t'];
    return { Attributes: item };
  }
  throw new Error('unexpected ' + name);
};
let lastPrompt = '';
BedrockRuntimeClient.prototype.send = async (cmd) => (lastPrompt = cmd.input.messages[0].content[0].text, {
  output: { message: { content: [{ text: 'Sure! {"answer":"Go to SoDo Emergency Warming Site.","picks":["c08","nope"]}' }] } },
});
SNSClient.prototype.send = async (cmd) => { sent.push(cmd); return {}; };

const centers = await import('../src/centers.mjs');
const ask = await import('../src/ask.mjs');
const alerts = await import('../src/alerts.mjs');
const sim = await import('../src/simulate.mjs');
const { isOpenAt } = await import('../src/shared.mjs');

const ev = (method, body, extra = {}) => ({
  requestContext: { http: { method } }, body: body && JSON.stringify(body), ...extra,
});

test('GET /centers seeds and lists', async () => {
  const r = await centers.handler(ev('GET'));
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).centers.length, 10);
});

test('PUT /centers requires staff key', async () => {
  const r = await centers.handler(ev('PUT', { available: 3 }, { pathParameters: { id: 'c01' }, headers: {} }));
  assert.equal(r.statusCode, 401);
});

test('PUT /centers updates and rejects over capacity', async () => {
  const ok = await centers.handler(ev('PUT', { available: 3 }, { pathParameters: { id: 'c01' }, headers: { 'x-staff-key': 'secret123' } }));
  assert.equal(ok.statusCode, 200);
  assert.equal(JSON.parse(ok.body).center.available, 3);
  const bad = await centers.handler(ev('PUT', { available: 999 }, { pathParameters: { id: 'c01' }, headers: { 'x-staff-key': 'secret123' } }));
  assert.equal(bad.statusCode, 400);
});

test('POST /ask returns Bedrock answer with only real site ids', async () => {
  const r = await ask.handler(ev('POST', { question: 'open all night with my dog', lat: 47.6, lng: -122.33 }));
  const body = JSON.parse(r.body);
  assert.equal(r.statusCode, 200);
  assert.match(body.answer, /SoDo/);
  assert.deepEqual(body.picks, ['c08']);
});

test('POST /subscribe validates email', async () => {
  assert.equal((await alerts.subscribe(ev('POST', { email: 'bad' }))).statusCode, 400);
  assert.equal((await alerts.subscribe(ev('POST', { email: 'a@b.org' }))).statusCode, 200);
});

test('isOpenAt handles overnight hours', () => {
  const c = { open: '19:00', close: '07:00' };
  assert.equal(isOpenAt(c, new Date('2026-12-18T06:00:00Z'), 'UTC'), true);  // 06:00
  assert.equal(isOpenAt(c, new Date('2026-12-18T12:00:00Z'), 'UTC'), false); // 12:00
  assert.equal(isOpenAt(c, new Date('2026-12-18T22:00:00Z'), 'UTC'), true);  // 22:00
});

test('/ask sends eligibility and count age to the model', async () => {
  await ask.handler(ev('POST', { question: 'woman, no ID' }));
  assert.match(lastPrompt, /"who":\["men"\]/);
  assert.match(lastPrompt, /"access":\["no_id","low_barrier"\]/);
  assert.match(lastPrompt, /"countAgeMin":\d+/);
});

test('demo simulator never touches frozen sites and stays within capacity', async () => {
  const before = Object.fromEntries(table.map((c) => [c.id, c.updatedAt]));
  for (let i = 0; i < 5; i++) await sim.handler();
  for (const c of table) {
    assert.ok(c.available >= 0 && c.available <= c.capacity, c.id);
    if (['c02', 'c10'].includes(c.id)) assert.equal(c.updatedAt, before[c.id]);
  }
});
