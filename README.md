# Background

Created using kiro.dev to learn agentic software development and learn advanced web development while creating a passion project.

# Jackpardy

A real-time trivia-night web app for playing with friends. The host manages a
question bank and runs a live session; players join from their phones, which act
as buzzers and scoreboards. First game mode is **Jackpardy** (a Jeopardy-style
board). More modes (e.g. Roulette) are added behind a shared `GameMode` abstraction.

## Architecture

```
┌─────────────┐   HTTP (REST)      ┌──────────────────────────┐
│   client    │ ─────────────────▶ │  server                  │
│  React/Vite │                    │  Express  (question bank) │
│  (host +    │   WebSocket        │  Socket.IO(live session)  │
│   players)  │ ◀────────────────▶ │  Prisma → SQLite (durable)│
└─────────────┘                    │  in-memory (live state)   │
                                   └──────────────────────────┘
        ▲ both import ▼
        └──── shared/ (TypeScript types + Socket.IO event contract)
```

Key principles:
- **Server is authoritative.** Clients render state; the server decides buzz order,
  scores, and turn flow. This prevents cheating and keeps everyone in sync.
- **Durable vs. ephemeral data.** The question bank lives in SQLite (via Prisma).
  Live game state (players, buzzes, scores during a game) lives in server memory.
- **Shared types.** `shared/` defines every cross-boundary shape once, so client and
  server can't drift out of sync.
- **Deployment-agnostic.** All environment-specific values come from env vars, so the
  same code runs locally (same-wifi) or on the internet later.

## Workspaces

- `shared/` — types + Socket.IO event contract used by both sides.
- `server/` — Express + Socket.IO + Prisma backend.
- `client/` — React + Vite frontend (host and player views).

## Tech stack & why

| Concern         | Choice                 | Why |
|-----------------|------------------------|-----|
| Language        | TypeScript (both ends) | One language, shared types, strong OOP support |
| Real-time       | Socket.IO              | Server→client push, auto-reconnect, rooms per session |
| Backend         | Node + Express         | Most-documented, pairs naturally with Socket.IO |
| Frontend        | React + Vite           | Large ecosystem, component model fits host/player views |
| Database        | SQLite via Prisma      | Zero-setup, type-safe, swap to Postgres by changing one line |
| Live game state | In-memory              | Fast; single authoritative instance (Redis later if scaling) |

## Prerequisites

- Node.js >= 20

## Setup

```bash
# 1. Install all workspace dependencies from the repo root
npm install

# 2. Configure the server
cp server/.env.example server/.env   # then edit HOST_PASSWORD etc.

# 3. Configure the client
cp client/.env.example client/.env

# 4. Build shared types (server & client import from shared/dist)
npm run build:shared

# 5. Create the SQLite database from the Prisma schema
npm run prisma:migrate --workspace=server -- --name init
```

## Run (development)

```bash
# Terminal 1 — backend (http://localhost:3001)
npm run dev:server

# Terminal 2 — frontend (http://localhost:5173)
npm run dev:client
```

Open http://localhost:5173. The Phase-1 screen shows whether the REST API and
WebSocket are both connected.

### Testing from a phone on the same wifi (dev)
Set `VITE_SERVER_URL` in `client/.env` to your machine's LAN IP (e.g.
`http://192.168.1.50:3001`), restart the client, and open
`http://<LAN-IP>:5173` on the phone.

## Roadmap

1. ✅ Scaffold
2. ✅ Question bank (REST + Prisma + host CRUD UI)
3. ✅ Session plumbing (room codes, QR join, lobby, teams, reconnect, host overrides)
4. ✅ Buzzer core (authoritative ordering, lockout, host judging, board display scaffold)
5. ✅ Jackpardy game flow (board, Daily Double, steal, 2 rounds, Final Jackpardy)
6. Polish (reconnection, scoreboards, mobile)
7. Later: Roulette mode + internet deployment (Docker)
```
