# Winter Hacks submission: copy-paste answers

> Fill in the links once they exist. **Before you paste the two feedback answers at the bottom, rewrite them in your own words based on what actually happened when you deployed.** Judges say specific feedback shows you understood the tools.

---

## Project title
WarmRoute: live warming-center availability, AI matching and cold-night alerts on AWS

## GitHub link
https://github.com/Ashvathram/WinterHacks

## Deployed link
https://main.d2am2mflxir1bs.amplifyapp.com

## YouTube video demo link
`<unlisted YouTube link>` (script below, under 3 minutes)

---

## What does your project do?

Every winter, people experiencing homelessness walk across the city in freezing weather to a warming center or shelter, only to find it full or closed. Outreach workers spend whole nights phoning sites to find a free bed. The information exists, but it's spread across phone calls, PDFs and social media posts that are out of date within an hour.

**WarmRoute puts the live space count of every warming center, shelter and hot-meal site on one map.**

- **For people who need warmth:** a mobile-first map and list showing which sites are open *right now* and how many spaces they have, sorted so places with space come first. Each site shows hours, amenities (overnight, pets allowed, wheelchair accessible, meals, families, showers, phone charging), walking directions and tap-to-call.
- **Ask WarmRoute (AI):** type your situation in plain words, like "somewhere open all night that takes my dog" or "I have two kids and need food". Amazon Bedrock picks the best 1–3 real sites, using only live data from the database, so it can't make up a shelter.
- **Who can stay:** filters for women, men, families, youth 18–24, "no ID needed" and "no sobriety rule". In practice these rule people out more often than amenities do, so nobody gets sent to a site that will turn them away.
- **Freshness warnings:** a count older than 2 hours is faded and marked "may be out of date, call first", and ranked below fresh counts. A stale "has space" is how people end up walking to a full shelter.
- **For site staff and volunteers:** a two-tap "Staff update" screen. Pick your site, press − or +, save, and everyone's map updates. This keeps people from walking to a full site in the cold.
- **Cold-night alerts:** outreach workers, case managers and neighbors subscribe with an email. Every evening the system checks the overnight forecast, and if it will feel 0°C or colder it emails the list of sites that still have space.
- Live temperature with a cold-weather banner, an accessible design (keyboard and screen reader), and "open now" calculated in the city's own time zone.

**Who it's for:** first, the people who help: outreach workers, case managers, 211 operators, librarians and hospital discharge staff, who have phones and data and today spend hours calling around for a free bed. Second, anyone with a phone, including people experiencing homelessness directly (it's mobile-first, light on data, and tap-to-call). The biggest risk is data freshness, so updating is two taps and stale counts are flagged instead of hidden. The demo uses fictional sites in Seattle. A city can load its real sites into the database without changing any code.

Repo: https://github.com/Ashvathram/WinterHacks · Live: https://main.d2am2mflxir1bs.amplifyapp.com

---

## How did you use AWS in your project?

WarmRoute is fully serverless on AWS and defined as infrastructure as code with **AWS SAM** (`backend/template.yaml`), deployed through **AWS CloudFormation** with one `sam deploy`.

**AWS services**
- **AWS Amplify Hosting:** builds and hosts the Vite frontend straight from GitHub (`amplify.yml`), with the API URL injected as an environment variable.
- **Amazon API Gateway (HTTP API):** REST endpoints `GET /centers`, `PUT /centers/{id}`, `POST /ask`, `POST /subscribe`, with CORS and throttling.
- **AWS Lambda (Node.js 22, arm64/Graviton):** four functions. `centers` handles listing and staff updates, `ask` the AI matching, `subscribe` alert sign-ups, and `coldCheck` the nightly forecast and alert.
- **Amazon DynamoDB (on-demand):** stores each site and its live availability. Staff updates use a *condition expression*, so a site can never report more spaces than its capacity. The table seeds itself on first run.
- **Amazon Bedrock (Amazon Nova Lite via the Converse API):** turns a plain-language need into ranked site picks. The prompt contains only live DynamoDB data, and the Lambda filters the model's picks to real site IDs, so answers stay grounded.
- **Amazon SNS:** an email topic for cold-night alerts. Users subscribe from the app and confirm by email.
- **Amazon EventBridge Scheduler:** runs `coldCheck` daily at 5pm in the city's time zone (`ScheduleExpressionTimezone`), and a demo simulator every 20 minutes that stands in for site staff on the public demo.
- **AWS IAM:** least-privilege policies per function (for example only `sns:Subscribe` on one topic, and DynamoDB access scoped to one table).
- **AWS X-Ray + Amazon CloudWatch:** tracing and logs on every function.

**AWS open source**
- **AWS SAM (Serverless Application Model) and SAM CLI:** the template, local build and deploy.
- **AWS SDK for JavaScript v3:** modular clients `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-bedrock-runtime` and `@aws-sdk/client-sns`. The backend has a test suite that stubs these clients, so the handlers run without an account.

---

## Team leader's contributions
Solo project. I designed and built everything:
- Product and UX: researched the problem, designed the find, staff update and cold alert flows, and made the layout mobile-first and accessible.
- Frontend: Vite + Leaflet map, availability ranking, filters, the open-now logic in the city's time zone, and a demo mode that works with no backend.
- Backend: AWS SAM template, four Lambda functions, the DynamoDB data model with conditional updates, Bedrock prompt design with grounding and output validation, SNS alerts and the EventBridge schedule.
- Testing and deployment: Node test suite for all handlers, deployment with SAM and Amplify Hosting, README and architecture diagram, and the demo video.

## Second team member's contributions
N/A (solo)

---

## Video script (aim for 2:30)

**0:00–0:20 · Problem.** "When it's freezing, people walk to a shelter only to find it full. Outreach workers spend hours calling around. WarmRoute shows which warm places have space right now."

**0:20–1:20 · Demo.**
1. Home: temperature banner, map, green, amber and red pins, sites with space first. Toggle "Pets OK" and "Overnight".
2. Ask: type "somewhere open all night that takes my dog". The Bedrock answer appears and the map flies to the site.
3. Staff update: pick SoDo, press − twice, save. Switch back and the count has changed.
4. Cold alerts: subscribe, and show the confirmation email or a sample alert email.

**1:20–2:10 · Tech and AWS.** Show the architecture diagram from the README: Amplify → API Gateway → Lambda → DynamoDB / Bedrock / SNS, with EventBridge running the nightly check. Mention SAM infrastructure as code, Graviton Lambdas, conditional writes and the grounded AI.

**2:10–2:30 · Learning and what's next.** One honest thing you learned (for example, enabling Bedrock model access or SNS email confirmation). Next steps: Cognito staff accounts, SMS for people without data, multilingual answers.

---

## Feedback: what you didn't like (DRAFT, rewrite from your real experience)
- **Amazon Bedrock:** model access is a separate step in the console, and the error you get before enabling it (AccessDeniedException) doesn't say which model or region to enable. The difference between a model ID and a cross-region *inference profile* ID (`us.amazon.nova-lite-v1:0`) wasn't obvious from the Converse docs.
- **AWS SAM:** `sam deploy --guided` asks many questions at once, and some IAM capability errors only show up after a long CloudFormation wait. A faster pre-deploy check would help.
- **Amazon SNS:** email subscriptions stay "pending confirmation" with no way to see that from the app, and the confirmation email looks generic, so users may think it's spam.
- **AWS Amplify:** for a monorepo, it isn't obvious that `AMPLIFY_MONOREPO_APP_ROOT` must match `appRoot` in `amplify.yml`.

## Feedback: what you liked (DRAFT, rewrite from your real experience)
- **AWS SAM:** one short template created the API, four Lambdas, the table, topic, schedule and IAM roles. Policy templates like `DynamoDBCrudPolicy` and `SNSPublishMessagePolicy` saved writing IAM by hand.
- **Bedrock Converse API:** one request shape for any model, so switching models is just a parameter. Nova Lite was fast and cheap enough for a public endpoint.
- **DynamoDB:** condition expressions made the "never more than capacity" rule a single line, with no race conditions.
- **EventBridge Scheduler:** `ScheduleExpressionTimezone` let me schedule "5pm Seattle time" with no UTC math.
- **Lambda Node.js 22:** the AWS SDK v3 is built in, so there was no bundling and deploys were fast.
