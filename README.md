# 🧣 Blanket Run

**Blanket Run** gets donated blankets and jackets from collection points to the night shelters that need them, through local volunteers. Collection points log stock, shelters post what they need, and volunteers claim one trip at a time. The stock count stays exact even when twenty volunteers tap Claim at the same moment, or a shelter changes its request while a volunteer is already on the road.

Built for **AWS Winter Hacks** (17–20 December 2026).

[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen)](https://blanket-run-wemvcu.amplify.app/#/)
[![Backend](https://github.com/ganeshkarthik016/blanket_run/actions/workflows/deploy.yml/badge.svg)](https://github.com/ganeshkarthik016/blanket_run/actions/workflows/deploy.yml)
[![Frontend checks](https://github.com/ganeshkarthik016/blanket_run/actions/workflows/frontend.yml/badge.svg)](https://github.com/ganeshkarthik016/blanket_run/actions/workflows/frontend.yml)

[Live Demo](https://blanket-run-wemvcu.amplify.app/#/) · [Impact Page](https://blanket-run-wemvcu.amplify.app/#/impact) · [Report a Bug](https://github.com/ganeshkarthik016/blanket_run/issues) · [Request a Feature](https://github.com/ganeshkarthik016/blanket_run/issues)

---

## Table of Contents

- [The Problem](#-the-problem)
- [Live Deployment](#-live-deployment)
- [How It Works](#-how-it-works)
- [Features](#-features)
- [How the Stock Stays Exact](#-how-the-stock-stays-exact)
- [Tech Stack](#️-tech-stack)
- [Architecture](#️-architecture)
- [Project Structure](#-project-structure)
- [Quick Start](#-quick-start)
- [CI/CD](#-cicd)
- [Documentation](#-documentation)
- [Team](#-team)
- [Future Work](#-future-work)

---

## ❄️ The Problem

Every winter, people give blankets and jackets, but the donations pile up in one place while a shelter across the city runs short. Coordinating over phone calls and group chats breaks down quickly: two volunteers drive to the same pile, a shelter that already got enough keeps receiving, and nobody can say how many blankets actually reached someone.

Blanket Run treats each donation like a delivery order. Every item is counted from the shelf to the shelter, and a delivery only counts once the shelter confirms it.

---

## 🌐 Live Deployment

| Component          | AWS service                             | URL / Notes                                                                                                                                                                                                                                                                                                                    |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend           | Amplify Hosting                         | [blanket-run-wemvcu.amplify.app](https://blanket-run-wemvcu.amplify.app/#/)                                                                                                                                                                                                                                                    |
| Public impact page | Amplify Hosting + public API route      | [/#/impact](https://blanket-run-wemvcu.amplify.app/#/impact), no sign-in needed                                                                                                                                                                                                                                                |
| REST API           | API Gateway HTTP API + Lambda (Express) | [dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/health) · base `/api/v1`, Cognito JWT (public: [`/health`](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/health), [`/api/v1/stats`](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/api/v1/stats)) |
| Live updates       | API Gateway WebSocket API + Lambda      | Pushes "something changed" so pages refresh at once                                                                                                                                                                                                                                                                            |
| Database           | DynamoDB                                | 7 tables, every stock change is one transaction                                                                                                                                                                                                                                                                                |
| Sign-in            | Cognito user pool                       | Groups: provider, shelter, volunteer                                                                                                                                                                                                                                                                                           |
| Timers             | EventBridge Scheduler                   | Releases unclaimed holds, plus a 5-minute recovery sweep                                                                                                                                                                                                                                                                       |
| Road distances     | Amazon Location Service (routes)        | Falls back to an estimate if a route is slow                                                                                                                                                                                                                                                                                   |
| Email              | Amazon SES                              | Key events: help on the way, donation arrived, items returning, trip not delivered                                                                                                                                                                                                                                             |

---

## 🚚 How It Works

```text
  Collection point            Volunteer                     Shelter
  ────────────────            ─────────                     ───────
  logs 30 blankets  ───────▶  sees "30 blankets near you"   posts "need 20, URGENT"
                              claims 10  ─────────────────▶ sees "10 coming"
  reads pickup code ◀──────── enters pickup code
                              picks up, taps Navigate
                              (you → collection point → shelter)
                              arrives ──────────────────────▶ reads handoff code
                              enters handoff code  ✓ Delivered
  stock: 10 delivered                                        need: 10 delivered
```

---

## ✨ Features

**For volunteers**

- 🗺️ Map and board of nearby pickups, ranked by urgency, how long a shelter has waited, and trip length
- 📏 "How far will you go?" filter (2, 5, 10, 20 km or any). Both legs must fit: to the pickup, and pickup to shelter
- 🧭 One-tap **Navigate** in Google Maps: your location → collection point → shelter
- ⏳ A claim holds the stock for 30 minutes, then goes back on the board by itself
- 🔐 Pickup code from the collection point, handoff code from the shelter
- ✅ A clear "Delivered" moment once the shelter confirms

**For shelters**

- 📝 Post needs by item, size and urgency, and change or cancel them at any time
- 📍 Live dot of the volunteer on the way, shared only during an active delivery
- 🔢 A private 4-digit handoff code per request, which can be replaced if a volunteer gets it wrong 5 times
- 🚨 "Report not delivered" on trips that pass their hand-over time

**For collection points**

- 📦 Log donations and see every item split into on the shelf, claimed, on the road, delivered and written off
- 🔢 A pickup code per trip, so only the volunteer who is really there can collect
- 📜 Full stock history for each donation, and a "fewer on the shelf?" write-off with a reason

**For everyone**

- 🌡️ Weather-aware matching: when the overnight temperature is set to drop, the board explains why a shelter moved up
- 🔔 Live notifications (bell, WebSocket, and email for key events)
- 🇮🇳 English and हिंदी, switchable on every screen
- 📱 Phone-first layout, installable from the browser ("Add to Home Screen")
- 📊 Public [Impact page](https://blanket-run-wemvcu.amplify.app/#/impact) with live totals, counts only, no names or places
- 🏁 Race test page: run 20 volunteers claiming at once against the real code and watch nothing get oversold

**When things go wrong**

| Situation                                                | What happens                                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Two volunteers claim the last blankets                   | One wins, the other is told exactly how many are left                                                      |
| A volunteer claims and never shows up                    | The hold expires and the stock goes back on the board                                                      |
| Fewer on the shelf than expected                         | The volunteer enters the real count; the difference is written off and the shelter gets the room back      |
| The shelter needs fewer while a volunteer is on the road | The volunteer drops part of it and picks one of the 3 nearest shelters that still need the rest, or brings it back and enters the collection point's return code, which puts it straight back on the board |
| Wrong code typed 5 times                                 | The code locks; only its owner can make a new one                                                          |
| A volunteer picks up and never arrives                   | After the deadline the shelter or collection point reports it: items written off, request reopens          |

---

## 🧮 How the Stock Stays Exact

Every blanket is always in exactly one of five buckets:

```text
available → reserved → inTransit → delivered
                  ↘            ↘
                    adjusted (short count, damaged, never arrived)
```

- **One transaction per change.** Every claim, pickup, delivery, cancel or reroute is a single DynamoDB `TransactWriteItems` that updates the stock, the shelter's request, the volunteer and the trip together, with conditions such as "only if at least 10 are still available". It either all happens or none of it does.
- **An append-only ledger.** Each change also writes a `StockMovements` row. Replaying the ledger gives back every bundle's numbers exactly.
- **A live integrity check.** `GET /integrity` checks that every bundle adds up and that every count matches the trips. Collection points see the result under their stock.
- **Proven under load.** The race test sends 20 simultaneous claims at 30 blankets. Exactly 6 win, 14 are turned away, and 0 are oversold.

---

## 🛠️ Tech Stack

| Layer        | Technologies                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **Frontend** | React 18, Vite, React Router (hash routes), Tailwind CSS v4, Leaflet, Axios, Amplify Auth, Vitest                       |
| **Backend**  | Node.js 20, Express on Lambda (serverless-http), Zod, a small Mongoose-style layer over DynamoDB                        |
| **AWS**      | API Gateway (HTTP + WebSocket), Lambda, DynamoDB, Cognito, EventBridge Scheduler, Amazon Location, SES, Amplify Hosting |
| **Security** | Cognito JWT, role groups, Cedar policy for who may see a live trip location                                             |
| **Data**     | Open-Meteo overnight forecast for weather-aware matching                                                                |
| **DevOps**   | Serverless Framework v3, GitHub Actions, Docker (DynamoDB Local)                                                        |

---

## 🏗️ Architecture

```text
                       ┌─────────────────────────────┐
                       │   React app (Amplify Hosting) │
                       │  EN / हिंदी · Leaflet · PWA    │
                       └──────┬───────────────┬──────┘
                    HTTPS + JWT│               │WSS
                               ▼               ▼
          ┌────────────────────────┐   ┌────────────────────────┐
          │ API Gateway HTTP API   │   │ API Gateway WebSocket  │
          │ Cognito JWT authorizer │   │ $connect / $disconnect │
          └───────────┬────────────┘   └───────────┬────────────┘
                      ▼                            ▼
          ┌────────────────────────┐   ┌────────────────────────┐
          │ Lambda: Express API    │──▶│ push "board.changed",  │
          │ routes → services      │   │ "claim.updated", bell  │
          └──┬─────────┬────────┬──┘   └────────────────────────┘
             │         │        │
             ▼         ▼        ▼
   ┌───────────────┐ ┌──────────────────┐ ┌────────────────────────┐
   │ DynamoDB      │ │ EventBridge      │ │ Amazon Location (road  │
   │ 7 tables +    │ │ Scheduler →      │ │ routes) · SES (email)  │
   │ stock ledger  │ │ expiry Lambda    │ │ Open-Meteo (forecast)  │
   └───────────────┘ └──────────────────┘ └────────────────────────┘

   Cognito user pool ──post-confirmation Lambda──▶ role group + Users row
```

---

## 📂 Project Structure

This repository is a monorepo with the backend, the frontend and shared docs.

```text
blanket_run/
├── backend/               # Express API on Lambda, other Lambdas, AWS resources, tests
├── frontend/              # React app, mock API, translations, tests
├── docs/                  # API contract, database schema, setup and Cedar/SAM guides
├── .github/workflows/     # Backend test + deploy, frontend checks, frontend publish
├── docker-compose.yml     # DynamoDB Local + admin UI for local development
└── README.md              # This file
```

> Setup steps, folder structures and scripts for each part are in the [Backend README](backend/README.md) and the [Frontend README](frontend/README.md).

---

## 🚀 Quick Start

**Just the frontend, no backend needed (mock data):**

```bash
git clone https://github.com/ganeshkarthik016/blanket_run.git
cd blanket_run/frontend
cp .env.example .env.local        # VITE_USE_MOCKS=true
npm ci
npm run dev                       # http://localhost:5173, pick a demo user on the login page
```

**Full stack on your laptop (no AWS account needed):**

```bash
docker compose up -d              # DynamoDB Local on :8000, admin UI on :8001
cd backend
cp .env.example .env
npm install
npm run db:tables && npm run db:seed
npm run dev                       # API on http://localhost:4000

# in another terminal
cd frontend
cp .env.example .env.local        # set VITE_USE_MOCKS=false
npm ci && npm run dev
```

Locally there is no Cognito: the login page shows demo users, and API calls carry an `x-dev-user: <userId>:<role>` header instead of a token.

---

## 🔄 CI/CD

| Workflow                                                                 | When                            | What it does                                                                                                |
| ------------------------------------------------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [`backend`](.github/workflows/deploy.yml)                                | Push or PR touching `backend/`  | Unit tests, controller tests, DynamoDB Local integration tests; on `main`, deploys with `serverless deploy` |
| [`Frontend checks`](.github/workflows/frontend.yml)                      | Push or PR touching `frontend/` | Installs and runs the Vitest suite                                                                          |
| [`Publish Blanket Run frontend`](.github/workflows/publish-frontend.yml) | Manual                          | Tests, builds with the live API and Cognito settings, deploys to Amplify Hosting and checks the result      |

**Release order:** when a change touches the backend, wait for the backend Deploy job to go green, then run Publish. The deploy job skips (still green) if the AWS secrets are missing, so check that it really ran.

---

## 📚 Documentation

| Doc                                   | What's inside                                                             |
| ------------------------------------- | ------------------------------------------------------------------------- |
| [API contract](docs/api.md)           | Every endpoint, request and response shape, error code, WebSocket message |
| [Database schema](docs/schema.md)     | The 7 DynamoDB tables, indexes, and which transaction touches what        |
| [Setup guide](docs/setup.md)          | Local setup, first AWS deploy, GitHub Actions and Amplify Hosting         |
| [Cedar + SAM demo](docs/cedar-sam.md) | Running the trip-privacy check locally with AWS SAM CLI                   |
| [Backend README](backend/README.md)   | Backend structure, scripts, environment, tests, deploy                    |
| [Frontend README](frontend/README.md) | Frontend structure, scripts, environment, translations, mocks             |

---

## 👥 Team

| Member         | GitHub                                                   |
| -------------- | -------------------------------------------------------- |
| Ganesh Karthik | [@ganeshkarthik016](https://github.com/ganeshkarthik016) |
| Gayathri       | [@gayathribellam](https://github.com/gayathribellam)     |
| Arshad         | [@arshadd18](https://github.com/arshadd18)               |
| Lasya          | [@lasyaklr](https://github.com/lasyaklr)                 |

---

## 🔭 Future Work

- 📲 Push notifications on the phone even when the app is closed
- 🗣️ Tamil, Telugu, Kannada, Malayalam and more, each reviewed by native speakers. Every screen already comes from one language file
- 🔁 A "found it" flow when a trip reported as not delivered turns up later
- 🚫 Pausing volunteers after repeated missed trips (already counted, not yet enforced)
- 🧾 Downloadable delivery receipts for donors
- 🏙️ Choosing the default language by city

---

<p align="center">
  <strong>Blanket Run</strong> · <em>Warmth moves when we do.</em>
</p>
