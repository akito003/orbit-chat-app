# Orbit — Real-Time Chat Application

**Orbit** is a full-stack real-time messaging web application built with React 19, Vite, Tailwind CSS v4, Zustand, Express 5, MongoDB/Mongoose, Socket.IO, Clerk authentication, Cloudinary signed media uploads, WebRTC calling, and Gemini AI ("Tuesday").

---

## Features

- **Clerk Authentication & Account Security**
  - Sign up and sign in via Clerk (email/password, Google OAuth, and Client Trust email verification)
  - Self-service **Forgot password?** flow using Clerk's `reset_password_email_code` strategy (with guidance for unmigrated legacy accounts)
  - Verified Clerk session JWT enforcement on HTTP REST routes (`@clerk/express`) and Socket.IO handshakes
  - Gradual bcrypt-to-Clerk migration support (`POST /api/auth/migrate-login`) with per-(IP, email) and IP-wide rate limiting
- **Friends System & User Discovery**
  - Search users (`GET /api/friends/discover`), send/cancel/accept/reject friend requests, and unfriend with mutual authorization checks
  - Friend-scoped messaging, typing indicators, live online presence, and automatic call/story cleanup on unfriend
- **Real-Time Messaging, Pagination & Read Receipts**
  - Auto-growing multi-line composer (up to 5 lines, desktop `Enter` sends / `Shift+Enter` adds a newline, touch `Enter` adds a newline, IME composition safe, max `4000` characters)
  - Socket.IO bidirectional messaging with dynamic Clerk token refresh on reconnect, bounded auth retry backoff, offline/reconnecting status banner, and `after`-cursor reconnect backfill
  - Cursor-paginated message history (`GET /api/messages/:id?limit=30&before=...&after=...`) and top-scroll infinite loading
  - Three-state tracked delivery & seen read receipts (`Sent` / `Delivered` / `Seen`) via viewport visibility observer and cross-tab unread badge sync (`BroadcastChannel` + Socket.IO `message:status_update`)
- **Signed Cloudinary Media & Hardened Avatars**
  - Direct client-to-Cloudinary signed uploads for chat images (≤ 10 MB) and MP4/WebM videos (≤ 50 MB) with crash-safe orphan cleanup (`MediaUpload` + background scheduler)
  - Profile avatar updates resized client-side (≤ 512px) and restricted server-side to PNG/JPEG/WebP base64 data URLs ≤ 2 MB decoded size via a route-scoped JSON body limit
- **1:1 Voice & Video Calls + Call History**
  - Peer-to-peer WebRTC audio and video calling over Socket.IO signaling (`call:*` events) with optional Metered.ca TURN relay (`POST /api/calls/ice-servers`)
  - Camera on/off toggle via `replaceTrack`, flip camera, autoplay recovery button, ring timeout, and persistent call history entries in chat
- **Friend Status & 24-Hour Stories**
  - Ephemeral emoji + short-text status (`PUT/DELETE /api/status`) visible only to accepted friends, synced in real time via `status:update`
  - Friends-only 24-hour stories (`POST /api/stories`, `GET /api/stories/feed`, `POST /api/stories/:id/view`, `GET /api/stories/:id/viewers`, `DELETE /api/stories/:id`) for images (≤ 10 MB), videos (≤ 20 MB, ≤ 15s), and text gradients, with viewer progression, viewers list, inline delete confirm, and Cloudinary-first cleanup
- **Tuesday AI Companion**
  - Private per-user AI conversations backed by Google Gemini with automatic quota fallback (`gemini-3.8-flash` → `gemini-3.6-flash`), 20-turn prompt context, and 100-message storage cap
- **Production Hardening**
  - `helmet` security headers (CSP/COEP currently relaxed), configurable `CORS_ORIGIN` and `TRUST_PROXY`, endpoint-level rate limits returning HTTP `429` + `Retry-After`, `GET /api/health` (`200` when DB connected / `503` when disconnected), exit-on-DB-failure in production, `SIGTERM`/`SIGINT` graceful shutdown, and single-origin SPA static hosting when `NODE_ENV=production`

---

## Project Structure

```
CHAT-APP/
├── .github/workflows/ci.yml   # GitHub Actions CI (install, lint, tests, build on Node 22)
├── docs/LEGACY_NAMES.md       # Intentional legacy "pulse" identifier notes
├── Dockerfile                 # 3-stage single-container build (node:22-bookworm-slim)
├── backend/
│   ├── src/
│   │   ├── config/            # Brand, security (CORS, trust proxy), rate-limit constants
│   │   ├── controllers/       # Auth, messages, friends, media, calls, status, stories, AI
│   │   ├── lib/               # DB, Clerk sync, Cloudinary, callManager, status, shutdown, Socket.IO
│   │   ├── middleware/        # Clerk auth guard & in-memory rate limiters
│   │   ├── models/            # User, Message, Friendship, MediaUpload, Story, StoryView, AiConversation
│   │   ├── routes/            # Express API routes (/api/*)
│   │   ├── services/          # Gemini AI client, Metered ICE servers, cleanup scheduler
│   │   └── index.js           # Express server & production SPA static hosting
│   ├── tests/                 # 22 automated Node test suites
│   ├── .env.example
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/        # Chat canvas, OrbitRail, Discover, Stories, Status, Calls, Auth UI
    │   ├── lib/               # Config, Axios, upload/compression, receipts, calls, stories, motion
    │   ├── pages/             # HomePage, DiscoverPage, LoginPage, SignUpPage, ProfilePage
    │   ├── store/             # Zustand stores (Auth, Chat, Friend, Story, Call, AI)
    │   └── styles/fonts.css   # Self-hosted Latin variable fonts
    ├── tests/                 # 25 automated Node test suites
    ├── .env.example
    ├── eslint.config.js
    └── package.json
```

---

## Environment Variables

Do **not** commit real secrets. Copy `.env.example` values as templates and configure real values in `backend/.env`, `frontend/.env`, or your host's environment settings.

### Backend (`backend/.env.example`)
- `MONGODB_URI`
- `PORT` (defaults to `5001`)
- `NODE_ENV` (`development` or `production`)
- `TRUST_PROXY` (set to `1` behind a reverse proxy such as Render)
- `CORS_ORIGIN` (comma-separated origins, defaults to `http://localhost:5173`)
- `CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_JWT_KEY` (optional, for networkless Clerk JWT verification)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `GEMINI_API_KEY`
- `GEMINI_PRIMARY_MODEL` (optional, default `gemini-3.8-flash`)
- `GEMINI_FALLBACK_MODEL` (optional, default `gemini-3.6-flash`)
- `GEMINI_MODEL` (optional legacy fallback alias if `GEMINI_PRIMARY_MODEL` is unset)
- `GEMINI_THINKING_LEVEL` (optional, default `LOW`)
- `METERED_APP_NAME` (optional Metered.ca TURN subdomain; falls back to STUN if unset)
- `METERED_API_KEY` (optional Metered.ca TURN API key)

### Frontend (`frontend/.env.example`)
- `VITE_CLERK_PUBLISHABLE_KEY`
- `VITE_API_BASE_URL` (optional; leave empty for same-origin builds and the Vite dev proxy)
- `VITE_FORCE_TURN_RELAY` (optional dev flag; `true` sets `iceTransportPolicy: "relay"`)
- `VITE_CALL_DEBUG` (optional dev flag; `true` logs WebRTC call diagnostics without SDP/IPs)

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
   npm --prefix backend run build
   NODE_ENV=production node backend/dist/index.js
   ```

---

## Testing, Linting & Build

```bash
# Backend test suites (22 suites)
npm --prefix backend test

# Frontend test suites (25 suites)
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
- **Runtime environment variables:** `MONGODB_URI`, `PORT`, `NODE_ENV`, `TRUST_PROXY`, `CORS_ORIGIN`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_THINKING_LEVEL`, `METERED_APP_NAME`, `METERED_API_KEY`.

```bash
# Build single-container image
docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=<your_publishable_key> -t orbit .

# Run locally with runtime env file
docker run --env-file backend/.env -p 3001:3001 orbit
```

The container `HEALTHCHECK` probes `GET /api/health` and returns `503` whenever MongoDB is disconnected.

---

## Known Limits

- **No end-to-end encryption (E2EE):** Messages, statuses, stories, and Tuesday AI conversations are transmitted over HTTPS/WSS and stored as plaintext / standard HTTPS URLs in MongoDB and Cloudinary. WebRTC call media uses standard browser DTLS-SRTP encryption. Cloudinary delivery URLs are not signed/private.
- **Single-instance in-memory state:** Rate limiters, Socket.IO presence, typing indicators, and active call state/timers live in process memory (`Map`/`Set`) and do not survive restarts or scale horizontally without a shared store/adapter.
- **No background push or closed-tab ringing:** There is no Service Worker or Web Push integration; incoming calls only ring while a tab is open.
- **Scope exclusions:** 1:1 chats only (no groups), no user block/report flow, no account deletion, no display name editing, no DM message edit/delete/reply/reactions/forward, no generic file attachments or voice notes, and client-side ephemeral unread counts (reset on full reload).
- **Security headers & minor hardening:** Helmet's CSP and COEP are currently disabled so Clerk/Cloudinary assets load cleanly; read-only REST endpoints and non-call socket events (`typing:*`, `message:delivered`, `message:seen_bulk`) do not yet have dedicated rate limits; previous avatar files are not deleted from Cloudinary on upload.
- **Legacy internal identifiers:** Some internal identifiers (e.g., Cloudinary folders `pulse/messages/*`, `pulse/stories/*`, `pulse-unread-sync` BroadcastChannel, `@clerk.pulse` fallback email domain) intentionally retain the original `"pulse"` prefix — see [docs/LEGACY_NAMES.md](docs/LEGACY_NAMES.md).
