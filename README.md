# 🔥 WarmRoute

**Find a warm place with space, right now.**

Every winter, people sleeping outside walk across the city to a warming center or shelter only to find it full or closed. Outreach workers spend the night phoning sites to find a free bed. WarmRoute puts the live space count of every warming center, shelter and hot-meal site on one map. Site staff update it in two taps, and an AI assistant on **Amazon Bedrock** answers plain-language needs like *"somewhere open all night that takes my dog."*

> **Live:** https://main.d2am2mflxir1bs.amplifyapp.com
>
> Built solo for **Winter Hacks @ Amazon Build Center** · Social Good track

---

## What it does

| For | Feature |
|---|---|
| People who need warmth | Map and list of open sites, sorted by **has space → almost full → full → closed**, then distance. Live space bars, hours, amenities (overnight, pets, accessible, meals, families, showers, charging), walking directions and tap-to-call. |
| Anyone in a hurry | **Ask WarmRoute** (Amazon Bedrock, Nova Lite): describe your situation in plain words and get the best 1–3 real sites. Answers are grounded only in live data, so it can't make up sites. |
| Outreach workers, 211, case managers | **Who can stay** filters (women, men, families, youth 18–24, no ID needed, no sobriety rule), so nobody gets sent to a site that will turn them away. |
| Everyone, at 2am | **Freshness warnings**: any count older than 2 hours is faded, marked "may be out of date · call first", and ranked below fresh counts. The AI is told the same rule. |
| Site staff and volunteers | **Staff update** screen: pick your site, tap −/+, save. The new count shows on everyone's map within a minute. |
| Outreach workers, neighbors | **Cold-night alerts**: every evening an EventBridge schedule checks the overnight forecast. If it will feel 0°C or colder, Amazon SNS emails subscribers the sites that still have space. |
| Everyone | Live temperature and a cold-weather banner, mobile-first layout, keyboard and screen-reader friendly, and "open now" calculated in the city's time zone. |

## Architecture

```mermaid
flowchart LR
  U[Browser / phone] -->|static site| AMP[AWS Amplify Hosting]
  U -->|REST JSON| APIGW[Amazon API Gateway HTTP API]
  APIGW --> L1[Lambda: centers<br/>GET list, PUT staff update]
  APIGW --> L2[Lambda: ask]
  APIGW --> L3[Lambda: subscribe]
  L1 --> DDB[(Amazon DynamoDB<br/>Centers table)]
  L2 --> DDB
  L2 --> BR[Amazon Bedrock<br/>Nova Lite, Converse API]
  L3 --> SNS[Amazon SNS topic]
  EB[Amazon EventBridge Scheduler<br/>daily 5pm] --> L4[Lambda: coldCheck]
  L4 --> OM[Open-Meteo forecast]
  L4 --> DDB
  L4 --> SNS
  SNS -->|email| S[Subscribers]
```

* **Infrastructure as code:** everything in `backend/template.yaml` (AWS SAM). One `sam deploy` creates the full stack.
* **Serverless and pay-per-use:** Lambda on Graviton (arm64), DynamoDB on-demand, HTTP API with throttling. It costs about $0 at hackathon scale.
* **Observability:** AWS X-Ray tracing is on for every function, and logs go to CloudWatch.
* **Safety:** the staff key is a `NoEcho` CloudFormation parameter. Updates are validated against capacity with a DynamoDB condition expression. The model's picks are filtered to real site IDs.

### Tech stack

* **Frontend:** Vanilla JS + Vite, Leaflet + OpenStreetMap tiles, Open-Meteo weather
* **Backend:** Node.js 22 Lambdas (ES modules, AWS SDK v3), AWS SAM
* **AWS:** Amplify Hosting, API Gateway, Lambda, DynamoDB, Bedrock, SNS, EventBridge Scheduler, IAM, CloudFormation, X-Ray, CloudWatch

```
WinterHacks/
├── amplify.yml            # Amplify Hosting build for the frontend
├── frontend/              # Vite app
│   ├── index.html
│   └── src/  main.js · api.js · logic.js · style.css · data/centers.json
└── backend/               # AWS SAM app
    ├── template.yaml
    ├── src/  centers.mjs · ask.mjs · alerts.mjs · shared.mjs · seed.json
    └── test/ handlers.test.mjs
```

## Run it locally

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Without `VITE_API_URL` the app runs in **demo mode**: bundled sample data, staff updates saved in your browser, and Ask uses a keyword matcher instead of Bedrock. Everything is clickable with no AWS account.

Tests (no AWS account needed): `npm test` in `frontend/` for the matching and eligibility rules, and in `backend/` for the Lambda handlers with a stubbed AWS SDK:

```bash
cd backend
npm install
npm test
```

## Deploy to AWS

Prerequisites: an AWS account, the [AWS CLI](https://aws.amazon.com/cli/) and [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html), and `aws configure` done. Use region `us-east-1`.

1. **Enable the model:** in the Amazon Bedrock console, open **Model access** and enable **Amazon Nova Lite**.
2. **Deploy the backend:**
   ```bash
   cd backend
   sam build
   sam deploy --guided --stack-name warmroute --capabilities CAPABILITY_IAM
   # StaffKey: choose a key for site leads (6+ chars)
   ```
   Copy the `ApiUrl` output.
3. **Deploy the frontend:** in the AWS Amplify console, choose **Create new app → GitHub**, then this repo and branch `main`. Amplify reads `amplify.yml`. Under **Environment variables** add `VITE_API_URL` = the `ApiUrl` from step 2 (and `AMPLIFY_MONOREPO_APP_ROOT` = `frontend` if Amplify asks). Deploy.
4. *(Optional)* Redeploy the backend with `SiteUrl` set to the Amplify URL, so alert emails link to the live map.

Test the alert path without waiting for a freezing night: open the `coldCheck` Lambda in the console and change `COLD_THRESHOLD_C` to `20`, then click **Test**.

## Data

**Demo simulator.** No real staff update the demo, so a scheduled Lambda (`simulate.mjs`, every 20 min) nudges most sites' counts the way staff would. It leaves two sites alone so the demo also shows stale counts. Set the stack parameter `DemoSimulator=false` for a real deployment.

The bundled sites are **fictional demo data** placed around Seattle. In production, cities or 211 programs would load their real site list into the DynamoDB table, and each site lead would get a staff key.

## What's next

* Per-site staff accounts with Amazon Cognito, instead of one shared key
* SMS alerts and a "text a question" number (SNS / Amazon Connect) for people without data plans
* Multilingual answers (Bedrock + Amazon Translate)
* Import from city open-data feeds and the HUD shelter inventory
