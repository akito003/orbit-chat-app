# Orbit — Real-Time Chat Application

**Orbit** is a full-stack real-time messaging web application built with React 19, Vite, Tailwind CSS v4, Zustand, Express 5, MongoDB/Mongoose, Socket.IO, Clerk authentication, Cloudinary signed media uploads, and Gemini AI ("Tuesday").

---

## Features

- **Clerk Authentication & Account Security**
  - Sign up and sign in via Clerk (email/password, Google OAuth, and Client Trust email verification)
  - Verified Clerk session JWT enforcement on HTTP REST routes (`@clerk/express`) and Socket.IO handshakes
  - Gradual bcrypt-to-Clerk migration support (`POST /api/auth/migrate-login`) with per-(IP, email) and IP-wide rate limiting
- **Friends System & User Discovery**
  - Search users (`GET /api/friends/discover`), send/cancel/accept/reject friend requests, and unfriend with mutual authorization checks
  - Friend-scoped messaging, typing indicators, and live online presence
- **Real-Time Messaging, Pagination & Read Receipts**
  - Socket.IO bidirectional messaging with dynamic Clerk token refresh on reconnect, bounded auth retry backoff, offline/reconnecting status banner, and `after`-cursor reconnect backfill
  - Cursor-paginated message history (`GET /api/messages/:id?limit=30&before=...&after=...`) and top-scroll infinite loading
  - Three-state tracked delivery & seen read receipts (`Sent` / `Delivered` / `Seen`) via viewport visibility observer and cross-tab unread badge sync (`BroadcastChannel` + Socket.IO `message:status_update`)
- **Signed Cloudinary Media & Hardened Avatars**
  - Direct client-to-Cloudinary signed uploads for chat images (<= 10 MB) and MP4/WebM videos (<= 50 MB) with crash-safe orphan cleanup (`MediaUpload` + background scheduler)
  - Profile avatar updates restricted to PNG/JPEG/WebP base64 data URLs <= 2 MB decoded size via a route-scoped JSON body limit
- **Tuesday AI Companion**
  - Private per-user AI conversations backed by Google Gemini with automatic quota-fallback (`gemini-3.8-flash` -> `gemini-3.6-flash`), 20-turn prompt context, and 100-message storage cap
- **Production Hardening**
  - `helmet` security headers, configurable `CORS_ORIGIN`, `TRUST_PROXY`, endpoint-level rate limits returning HTTP `429` + `Retry-After`, max 4000-char messages, `GET /api/health`, `SIGTERM`/`SIGINT` graceful shutdown, and single-origin `frontend/dist` static serving when `NODE_ENV=production`

---

## Project Structure

```
CHAT-APP/
├── .github/workflows/ci.yml   # GitHub Actions CI (install, lint, tests, build)
├── backend/
│   ├── src/
│   │   ├── config/            # Security (CORS, trust proxy) & rate-limit constants
│   │   ├── controllers/       # Auth, messages, friends, media, AI handlers
│   │   ├── lib/               # DB, Clerk sync, Cloudinary, shutdown, Socket.IO
│   │   ├── middleware/        # Clerk auth guard & in-memory rate limiters
│   │   ├── models/            # Mongoose schemas (User, Message, Friendship, MediaUpload, AiConversation)
│   │   ├── routes/            # Express API routes (/api/*)
│   │   ├── services/          # Gemini AI client & Cloudinary cleanup scheduler
│   │   └── index.js           # Express server & production SPA static hosting
│   ├── tests/                 # 16 automated Node test suites
│   ├── .env.example
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/        # Chat UI, Sidebar, ConnectionBanner, modals, GoogleIcon
    │   ├── lib/               # Config, Axios + 429 toast, Socket visibility & upload helpers
    │   ├── pages/             # HomePage, LoginPage, SignUpPage, ProfilePage
    │   └── store/             # Zustand stores (Auth, Chat, Friend, AI)
    ├── tests/                 # 11 automated Node test suites
    ├── eslint.config.js
    └── package.json
```

---

## Environment Variables

Do **not** commit real secrets. Set these variable names in `backend/.env` and `frontend/.env` (or deployment environment settings):

### Backend (`backend/.env`)
- `MONGODB_URI`
- `PORT` (defaults to `5001`)
- `NODE_ENV` (`development` or `production`)
- `CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_JWT_KEY` (optional, for networkless Clerk JWT verification)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `GEMINI_API_KEY`
- `GEMINI_PRIMARY_MODEL` (optional, default `gemini-3.8-flash`)
- `GEMINI_FALLBACK_MODEL` (optional, default `gemini-3.6-flash`)
- `GEMINI_THINKING_LEVEL` (optional, default `LOW`)
- `CORS_ORIGIN` (comma-separated origins, defaults to `http://localhost:5173`)
- `TRUST_PROXY` (set `1` or `true` behind reverse proxies such as Render)

### Frontend (`frontend/.env`)
- `VITE_CLERK_PUBLISHABLE_KEY`
- `VITE_API_BASE_URL` (optional; when empty, uses same-origin `/api` and Socket.IO default with Vite dev proxy in development or Express static hosting in production)

---

## Running Locally

1. **Install dependencies:**
   ```bash
   npm install --prefix backend
   npm install --prefix frontend
   ```

2. **Start backend & frontend dev servers (separate terminals):**
   ```bash
   npm --prefix backend run dev
   npm --prefix frontend run dev
   ```
   Frontend runs on `http://localhost:5173` and backend on `http://localhost:5001`.

3. **Production single-origin build & start:**
   ```bash
   npm --prefix frontend run build
   NODE_ENV=production node backend/src/index.js
   ```

---

## Testing, Linting & Build

```bash
# Backend test suites (16 suites)
npm --prefix backend test

# Frontend test suites (11 suites)
npm --prefix frontend test

# Frontend ESLint
npm --prefix frontend run lint

# Frontend production bundle
npm --prefix frontend run build
```

---

## Deploy with Docker

Orbit builds as a single container serving the Express API, Socket.IO, and built Vite SPA (`frontend/dist` copied to `./public`).

- **Build-time argument:** `VITE_CLERK_PUBLISHABLE_KEY` (`VITE_API_BASE_URL` is intentionally empty for same-origin serving).
- **Runtime environment variables:** `MONGODB_URI`, `PORT`, `NODE_ENV`, `TRUST_PROXY`, `CORS_ORIGIN`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_THINKING_LEVEL`.

```bash
# Build single-container image
docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=<your_publishable_key> -t pulse .

# Run locally with runtime env file
docker run --env-file backend/.env -p 3001:3001 pulse
```
