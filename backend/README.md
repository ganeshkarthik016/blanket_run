# ⚙️ Blanket Run — Backend

The serverless API for **Blanket Run**. One Express app runs on AWS Lambda behind API Gateway, and a few small Lambdas handle WebSocket connections, sign-up and timers. All data lives in DynamoDB, and every change to stock is a single transaction with a ledger row.

> Looking for the frontend? See the [Frontend README](../frontend/README.md).
> Looking for the project overview? See the [Root README](../README.md).

---

## Table of Contents

- [Tech Stack](#️-tech-stack)
- [Features](#-implemented-features)
- [Folder Structure](#-folder-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Available Scripts](#-available-scripts)
- [Testing](#-testing)
- [Deployment](#-deployment)
- [Rules for Contributors](#-rules-for-contributors)

---

## 🛠️ Tech Stack

| Category        | Technology                                                                 |
| --------------- | -------------------------------------------------------------------------- |
| Runtime         | Node.js 20, ES modules                                                     |
| API             | Express 4 on Lambda via serverless-http, API Gateway HTTP API              |
| Live updates    | API Gateway WebSocket API                                                  |
| Database        | DynamoDB (7 tables), AWS SDK v3, a small Mongoose-style model layer        |
| Validation      | Zod                                                                        |
| Auth            | Cognito JWT (aws-jwt-verify), role groups, Cedar policy for trip tracking  |
| Timers          | EventBridge Scheduler                                                      |
| Routing & email | Amazon Location Service routes, Amazon SES / Nodemailer                    |
| Infrastructure  | Serverless Framework v3 (`serverless.yml`), CloudFormation in `resources/` |

---

## ✨ Implemented Features

**Stock and trips**
Add stock, post needs, claim, cancel, hold expiry, pickup with count and pickup code, delivery with the shelter's handoff code, reroute to one of the 3 nearest open requests or return when a shelter needs fewer, returns finished with the collection point's code, write-offs, and reporting overdue trips as not delivered. Every one is a single `TransactWriteItems` with a `StockMovements` ledger row.

**Codes**
A 4-digit pickup code per trip (seen only by its collection point) and a handoff code per request (seen only by its shelter). Wrong codes count tries with a conditional write; the 5th locks the code until its owner replaces it.

**Matching**
The board pairs stock with open requests of the same item, ranks by urgency, waiting time and trip length, applies the volunteer's distance limit to both legs, and uses Amazon Location road routes for the nearest pairs with an estimate for the rest. A falling overnight temperature (Open-Meteo) moves a shelter up and the board says why.

**Notifications and location**
Bell rows, WebSocket pushes and email for key events. Nearby volunteers are alerted using a fresh live position or their saved home area. Live location is accepted only during a picked-up delivery, and a Cedar policy decides who may see it.

**Checks and demo**
`GET /integrity` verifies every bundle and count. `GET /stats` serves public impact totals. With `DEMO_MODE=true`, `POST /demo/race` runs a real race of simultaneous claims on throwaway stock.

---

## 📂 Folder Structure

```text
backend/
├── serverless.yml                # Every Lambda, API route and IAM permission
├── template.yaml                 # AWS SAM template for the local Cedar demo
├── resources/                    # CloudFormation: dynamodb.yml (generated), cognito.yml, scheduler.yml
├── deployment/                   # IAM policies for the GitHub Actions deploy users
├── scripts/                      # genTables, createLocalTables, seed, race, flowTest, samSmoke
├── test/                         # node --test suites (unit, controllers, DynamoDB Local)
└── src/
    ├── app.js                    # Express app: middlewares, routes, errors (no port, no Lambda)
    ├── handler.js                # Lambda entry (serverless-http)
    ├── local.js                  # Laptop entry (app.listen)
    ├── constants.js              # Every env value, enum and limit
    ├── auth/                     # Cedar policy for who may see a live trip location
    ├── routes/                   # One *.route.js per resource
    ├── controllers/              # Thin: read the request, call a service, send the response
    ├── services/
    │   ├── stock.service.js      # Every stock and need change, one transaction each
    │   ├── board.service.js      # Matching, ranking, integrity check
    │   ├── notify.service.js     # Bell + WebSocket + email
    │   ├── location.service.js   # Live location, nearby volunteers, trip tracking
    │   ├── weather.service.js    # Overnight low per shelter
    │   └── stats.service.js      # Public impact numbers
    ├── models/                   # DynamoDB models: Schema, pre("save"), methods, statics
    ├── validators/               # Zod request schemas
    ├── middlewares/              # Cognito token check and roles, validation, errors
    ├── functions/                # Other Lambdas: postConfirm, wsConnect, wsDisconnect, expireClaim
    └── utils/                    # apiError, apiResponse, asyncHandler, dynamoModel, ddb, geo, ids, ws, mailer, scheduler
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** v20 or higher
- **Docker** (for DynamoDB Local), or any DynamoDB-compatible local endpoint

### 1. Start a local database

From the repository root:

```bash
docker compose up -d       # DynamoDB Local on :8000, admin UI on :8001
```

### 2. Install and configure

```bash
cd backend
cp .env.example .env
npm install
```

### 3. Create the tables and demo data

```bash
npm run db:tables          # the 7 tables (add -- --reset to start fresh)
npm run db:seed            # demo collection points, shelters and volunteers
```

### 4. Run the API

```bash
npm run dev                # http://localhost:4000, restarts on changes
```

There is no Cognito locally. Send a demo identity in a header instead:

```bash
curl -H "x-dev-user: vol_1:volunteer" http://localhost:4000/api/v1/board
curl http://localhost:4000/api/v1/stats          # public, no header needed
```

Local-only `POST /api/v1/auth/register` and `/auth/login` also exist for Postman. They are not mounted on AWS.

---

## 🔐 Environment Variables

Copy `.env.example` to `.env`. Values are read in `src/constants.js`, except `ENABLE_WEATHER`, which the board service reads.

| Variable                                | Description                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| `IS_LOCAL`                              | `true` on your laptop: enables the `x-dev-user` header and local auth routes    |
| `STAGE`, `AWS_REGION`, `TABLE_PREFIX`   | Table names are `<TABLE_PREFIX>-<Table>`                                        |
| `DDB_ENDPOINT`                          | DynamoDB Local URL, e.g. `http://localhost:8000`                                |
| `PORT`                                  | Local API port (default `4000`)                                                 |
| `DEMO_MODE`                             | `true` turns on the race test and short timers (2-min holds, 5-min delivery deadline) |
| `CORS_ORIGIN`                           | Allowed frontend origin                                                         |
| `USER_POOL_ID`, `USER_POOL_CLIENT_ID`   | Empty locally; set by the deploy on AWS                                         |
| `MAIL_TRANSPORT`                        | `log` prints emails, `ses` or `gmail` sends them                                |
| `MAIL_FROM`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Sender settings for real email                                          |
| `ENABLE_WEATHER`                        | `false` skips the forecast call (useful in tests)                               |

Never commit `.env` or AWS keys.

---

## 📜 Available Scripts

| Script                     | Description                                                       |
| -------------------------- | ----------------------------------------------------------------- |
| `npm run dev`              | Start the API with auto-restart                                   |
| `npm start`                | Start the API once                                                |
| `npm run db:up`            | Start DynamoDB Local with Docker Compose                          |
| `npm run db:tables`        | Create the local tables                                           |
| `npm run db:seed`          | Load demo data                                                    |
| `npm run gen:tables`       | Regenerate `resources/dynamodb.yml` from the model schemas        |
| `npm test`                 | Unit tests                                                        |
| `npm run test:controllers` | Every route through the real Express stack, services stubbed      |
| `npm run test:local`       | Integration tests against DynamoDB Local on port `18072`          |
| `npm run flow`             | Every stock flow end to end against a running local API          |
| `npm run race`             | Simultaneous claims against a running local API                   |
| `npm run deploy`           | Regenerate tables, then `serverless deploy --stage dev`           |
| `npm run sam:*`            | Build and run the Cedar demo with AWS SAM CLI ([guide](../docs/cedar-sam.md)) |

---

## 🧪 Testing

```bash
npm test && npm run test:controllers
```

**Integration tests** need their own DynamoDB Local on port `18072`. They create tables with unique names and delete them afterwards:

```bash
docker run -d -p 18072:8000 amazon/dynamodb-local
npm run test:local
```

**Full flow:** start from a fresh database, then run the flow against the local API:

```bash
node --env-file=.env scripts/createLocalTables.js --reset && npm run db:seed
npm run dev                 # in another terminal
npm run flow                # ends with ALL PASSED
```

The flow covers the race, cancel and limits, short counts, wrong codes, a need cut mid-route with reroute and return, expiry, write-offs, a trip never delivered, and checks that the ledger replays exactly to every bundle.

---

## ☁️ Deployment

**Live API:** `https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/api/v1` · health check [`/health`](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/health) · public [`/api/v1/stats`](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/api/v1/stats). Every other route needs a Cognito token.

Pushing to `main` with changes in `backend/` runs the **backend** workflow: tests, then `npm run deploy` if the AWS secrets are set. If the secrets are missing, the deploy job is skipped but still shows green, so check that it actually ran.

To deploy by hand with your own AWS credentials:

```bash
npm run deploy
```

The deploy user needs the permissions in [`deployment/blanket-run-ci-policy.json`](deployment/blanket-run-ci-policy.json). The first deploy, Cognito test users and SES setup are covered step by step in the [setup guide](../docs/setup.md).

---

## 📏 Rules for Contributors

1. **Routes and controllers stay thin; services hold the logic.** A controller never touches two tables.
2. **Stock and need numbers change only in `stock.service.js`**, each change as one `TransactWriteItems` with a `StockMovements` row.
3. **Errors:** `throw new apiError(409, "Only 10 left", "STOCK_SHORT", [{ availableNow: 10 }])`. **Responses:** `res.status(200).json(new apiResponse(200, data, "Message"))`.
4. **Env values** are read only in `src/constants.js`.
5. **Tables** change only in the `*.model.js` schemas, followed by `npm run gen:tables`.
6. **Notifications never break a request:** they run after the transaction and catch their own errors.
7. **Secrets stay private:** pickup and handoff codes never go into events, logs or another role's response.
8. **API changes start in [`docs/api.md`](../docs/api.md)**, then the code and the frontend mocks.

---

<p align="center">
  <strong>Blanket Run</strong> · <em>Backend</em>
</p>
