// subscribe:  POST /subscribe { email } -> Amazon SNS email subscription (user confirms by email)
// coldCheck:  EventBridge schedule, every evening. If tonight's low is at or below the
//             threshold, publish an alert listing open sites with space.
import { SNSClient, SubscribeCommand, PublishCommand } from '@aws-sdk/client-sns';
import { json, parseBody, allCenters, isOpenAt } from './shared.mjs';

const sns = new SNSClient({});
const TOPIC = process.env.TOPIC_ARN;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function subscribe(event) {
  const { email } = parseBody(event);
  if (!email || !EMAIL_RE.test(email) || email.length > 254) {
    return json(400, { error: 'Enter a valid email address.' });
  }
  await sns.send(new SubscribeCommand({ TopicArn: TOPIC, Protocol: 'email', Endpoint: email }));
  return json(200, { message: 'Check your inbox and confirm the subscription from AWS to start getting cold-night alerts.' });
}

export async function coldCheck() {
  const lat = process.env.CITY_LAT;
  const lng = process.env.CITY_LNG;
  const threshold = Number(process.env.COLD_THRESHOLD_C || 0);
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    '&hourly=apparent_temperature&forecast_hours=16&timezone=auto');
  const data = await res.json();
  const low = Math.min(...data.hourly.apparent_temperature);

  if (low > threshold) {
    console.log(`Overnight low feels ${low}°C, above ${threshold}°C. No alert.`);
    return { alerted: false, low };
  }

  // Sites that will be open at 10pm-ish tonight, with space now.
  const tonight = new Date(Date.now() + 4 * 3600 * 1000);
  const sites = (await allCenters())
    .filter((c) => c.available > 0 && isOpenAt(c, tonight))
    .sort((a, b) => b.available - a.available)
    .slice(0, 6);

  const lines = sites.map((c) => `• ${c.name}: ${c.available} spaces, ${c.address}, ${c.phone}`);
  const message = [
    `WarmRoute cold-night alert: tonight will feel as cold as ${Math.round(low)}°C.`,
    '',
    sites.length ? 'Open tonight with space right now:' : 'No sites are reporting space right now. Call 211 for help.',
    ...lines,
    '',
    `Live map: ${process.env.SITE_URL || ''}`,
    'Please check on neighbors who are outside.',
  ].join('\n');

  await sns.send(new PublishCommand({
    TopicArn: TOPIC,
    Subject: `Freezing tonight (${Math.round(low)}°C): ${sites.length} warm places with space`,
    Message: message,
  }));
  console.log('Alert sent', { low, sites: sites.length });
  return { alerted: true, low, sites: sites.length };
}
