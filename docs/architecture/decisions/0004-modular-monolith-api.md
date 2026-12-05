# ADR-0004: Modular monolith API on Hono, no signaling service

Status: Accepted (implemented in apps/api: Hono modular monolith; confirmed 2026-12-05 audit)
Date: 2026-12-02
Requirements / decisions: CON-01, CON-02, SEC-08 to SEC-13, SEC-14

## Context
The API only does auth, guests, rooms, token issuing, owner actions, audit and rate limits. About 100 users. LiveKit already provides signaling and realtime events to clients.

## Decision
One API application (Hono, TypeScript) organized into modules (auth, rooms, tokens, audit, rate limiting) with Zod validation on every route and Drizzle for data. No separate signaling or realtime service. No WebSockets in the API.

## Alternatives considered
- Microservices (auth service, room service): no scale or team reason.
- Own WebSocket signaling server: duplicates LiveKit.
- A hosted backend platform (Supabase, Firebase): more vendors; guests and LiveKit tokens remain custom anyway.

## Consequences
- Good: small, easy to test, portable (Hono runs on Vercel and on plain Node).
- Cost: rate limiting needs shared state (Postgres table, `DATA_ARCHITECTURE.md`).
- Receives LiveKit webhooks (`participant_joined`) for removal enforcement, so it must be reachable from the LiveKit VM.

## Verify later
Argon2 binary inside a serverless function; webhook signature verification.
