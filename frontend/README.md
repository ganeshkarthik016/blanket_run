# 💻 Blanket Run — Frontend

The React app for **Blanket Run**, built with Vite. It gives collection points, shelters and volunteers their own dashboards, a live map, real-time updates over WebSockets, and the whole interface in English and हिंदी. It also runs fully on mock data, so you can work on the UI without a backend.

> Looking for the backend? See the [Backend README](../backend/README.md).
> Looking for the project overview? See the [Root README](../README.md).

**Live:** [blanket-run-wemvcu.amplify.app](https://blanket-run-wemvcu.amplify.app/#/)

---

## Table of Contents

- [Tech Stack](#️-tech-stack)
- [Features](#-implemented-features)
- [Pages](#-pages)
- [Folder Structure](#-folder-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Available Scripts](#-available-scripts)
- [Translations](#-translations)
- [Deployment](#-deployment)

---

## 🛠️ Tech Stack

| Category          | Technology                                              |
| ----------------- | ------------------------------------------------------- |
| Core              | React 18, Vite 6                                        |
| Routing           | React Router 7 with hash routes (`/#/volunteer`)        |
| State             | React Context (auth, language, socket, toasts, tour)    |
| Styling           | Tailwind CSS v4                                         |
| Maps              | Leaflet + React Leaflet, OpenStreetMap tiles            |
| API communication | Axios, with a mock adapter for backend-free work        |
| Auth              | AWS Amplify Auth (Cognito), tokens stored in cookies    |
| Real-time         | Browser WebSocket to API Gateway                        |
| Tests             | Vitest + Testing Library (jsdom)                        |

---

## ✨ Implemented Features

**Volunteers**
Board of nearby pickups with a map, distance filter for both legs, claim with a quantity picker, a hold countdown, pickup code entry, Google Maps navigation from your current position through the collection point to the shelter, handoff code entry, a "Delivered" thank-you card, a choice of the 3 nearest shelters or a return when a shelter needs fewer, return code entry, an overdue warning, a home area for alerts, and a history of past trips.

**Shelters**
Post and change needs, a handoff code per request with "Generate a new code" after 5 wrong tries, incoming trips with a live volunteer dot, and "Report not delivered" on overdue trips.

**Collection points**
Log donations, a stock bar per donation (on the shelf, claimed, on the road, delivered, written off), the pickup code for each waiting trip and the return code for items coming back, write-offs with a reason, full stock history, the integrity check result, and "Report not delivered" / "Report not returned" on overdue trips.

**Everyone**
Sign up and sign in with email codes, a first-time tour, a notification bell with live updates, an English / हिंदी switch remembered in a cookie, a public Impact page, a Race test page in demo mode, and an installable app with its own icon.

**Privacy**
The volunteer's position is uploaded only during a picked-up delivery. The board uses a one-time reading that stays on the phone except in the board request.

---

## 🗺️ Pages

| Route         | Who                   | What                                                     |
| ------------- | --------------------- | -------------------------------------------------------- |
| `/#/`         | Everyone              | Landing page (signed-in users go to their dashboard)     |
| `/#/impact`   | Everyone, no sign-in  | Live public totals                                       |
| `/#/login`    | Signed out            | Sign up / sign in (demo user picker when running locally) |
| `/#/volunteer`| Volunteers            | Board, map and active trips                              |
| `/#/shelter`  | Shelters              | Requests and incoming trips                              |
| `/#/provider` | Collection points     | Stock, waiting pickups and history                       |
| `/#/location` | Signed in             | Location pin (collection points, shelters) or home area (volunteers) |
| `/#/race`     | Signed in, demo mode  | Race test                                                |

Hash routes keep every page working after a refresh on static hosting.

---

## 📂 Folder Structure

```text
frontend/
├── public/                  # App icon, favicon and install manifest
├── scripts/
│   └── build-amplify.mjs    # Production build for Amplify Hosting
├── src/
│   ├── App.jsx              # Routes, public and private pages
│   ├── main.jsx             # React root, Amplify and cookie storage setup
│   ├── index.css            # Tailwind, colours, fonts, the one animation
│   ├── auth/                # Cookies and the local demo user
│   ├── conf/conf.js         # Every VITE_ value, read in one place
│   ├── context/             # Auth, Language, Socket, Toast, Onboarding
│   ├── services/            # api.js (axios + token) and one service per resource
│   ├── mocks/               # Mock data and a mock API that follows docs/api.md
│   ├── i18n/                # strings.js (en + hi), translate.js
│   ├── hooks/               # useLive, useHereOnce, useMyLocation, useCountdown, usePlaces
│   ├── pages/               # Landing, Impact, RaceTest, auth/, volunteer/, shelter/, provider/
│   ├── components/
│   │   ├── cards/           # TripCard, SuggestionRow, NeedCard, BundleCard, DeliveredCard ...
│   │   ├── layout/          # AppShell, NotificationBell
│   │   ├── map/             # PlacesMap
│   │   └── ui/              # Button, Stepper, StockStripe, Urgency, LanguageSwitch ...
│   └── utils/format.js      # Item labels, times, error and notification text, map links
├── amplify.jsonc            # Amplify Hosting build settings and SPA fallback
├── index.html
└── vite.config.js
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** 22.12+ or 24+
- For real data: the [Blanket Run backend](../backend/README.md) running locally or on AWS

### 1. Install

```bash
cd frontend
npm ci
```

### 2. Choose a mode

```bash
cp .env.example .env.local
```

| Mode                 | Set in `.env.local`                                                                    |
| -------------------- | -------------------------------------------------------------------------------------- |
| Mock data, no backend | `VITE_USE_MOCKS=true`                                                                  |
| Local backend        | `VITE_USE_MOCKS=false`, `VITE_API_URL=http://localhost:4000/api/v1`                    |
| AWS backend          | `VITE_USE_MOCKS=false`, plus the API, WebSocket and Cognito values from the deploy      |

Without a Cognito user pool (mocks or local backend), the login page shows demo users. Open a second tab to be someone else at the same time, for example a volunteer and a shelter.

### 3. Run

```bash
npm run dev                  # http://localhost:5173
```

### 4. Build

```bash
npm run build                # dist/
npm run preview              # serve the build locally
```

---

## 🔐 Environment Variables

All values are read in `src/conf/conf.js`. Vite only exposes variables that start with `VITE_`.

| Variable                    | Description                                                              |
| --------------------------- | ------------------------------------------------------------------------ |
| `VITE_USE_MOCKS`            | `true`: answers come from `src/mocks`, no backend needed                 |
| `VITE_API_URL`              | REST API base URL, ending in `/api/v1`                                   |
| `VITE_WS_URL`               | WebSocket URL; without it the app refreshes every few seconds instead   |
| `VITE_USER_POOL_ID`         | Cognito user pool; empty means local demo sign-in                        |
| `VITE_USER_POOL_CLIENT_ID`  | Cognito app client                                                       |
| `VITE_DEMO_MODE`            | `true` shows the Race test, only for a backend with `DEMO_MODE=true`     |

---

## 📜 Available Scripts

| Script                  | Description                                                   |
| ----------------------- | ------------------------------------------------------------- |
| `npm run dev`           | Start the Vite dev server                                     |
| `npm run build`         | Build for production                                          |
| `npm run build:amplify` | Build with the live settings (used by the Publish workflow)   |
| `npm run preview`       | Preview the production build                                  |
| `npm test`              | Run the Vitest suite                                          |

---

## 🌐 Translations

Every visible text comes from `src/i18n/strings.js`, which has an `en` and a `hi` block with the same keys. Components read text with `t()`:

```jsx
const { t } = useLanguage();
<Button>{t("trip.deliver")}</Button>
<p>{t("trip.due", { time: "10:43 PM" })}</p>
```

When you add a screen or a message:

1. Add the key to **both** `en` and `hi`. A test fails if a key is missing in either.
2. Never type English straight into JSX, or it stays English when someone switches to हिंदी.
3. Backend notifications arrive in English and are translated in `utils/format.js`.

Adding a language means adding one more block to `strings.js` and an option in `LanguageSwitch`.

---

## ☁️ Deployment

The app is hosted on **AWS Amplify Hosting**.

1. Pushes and pull requests that touch `frontend/` run the **Frontend checks** workflow (tests).
2. To release, run **Publish Blanket Run frontend** from the GitHub Actions tab. It tests, builds with the live API and Cognito settings, deploys, and checks the live site.
3. If the release also changes the backend, wait for the backend **Deploy** job to go green first.

---

<p align="center">
  <strong>Blanket Run</strong> · <em>Frontend</em>
</p>
