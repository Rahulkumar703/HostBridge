---
paths:
  - 'apps/api/**'
---

# API rules

Design: `docs/architecture/SYSTEM_ARCHITECTURE.md`, `SECURITY_ARCHITECTURE.md`, `DATA_ARCHITECTURE.md`, ADR-0004, ADR-0005, ADR-0009, ADR-0010.

- **Portable app:** `src/index.ts` default-exports the Hono app and stays free of Node-only code so it runs on Vercel or plain Node. Node-only code (the dev server) lives in `src/dev.ts`.
- **Validate everything:** every route parses input with a Zod schema from `packages/shared` and returns data parsed by a response schema. Never trust headers, bodies or params.
- **Auth:** `Authorization: Bearer` tokens only (no cookies). Access JWT 15 min (`jose`), rotating refresh tokens stored hashed. Passwords with Argon2. Generic error messages for sign-in and room codes (no enumeration).
- **Authorization on the server:** owner-only actions (remove, end) are checked in the API, never trusted from the client.
- **Rate limits** on login, register, join and token routes, backed by Postgres (functions share no memory).
- **Database:** Drizzle only, parameterized queries. **Never run or create a migration without the user's approval** (the API applies committed ones when it starts, ADR-0038, so starting it runs new ones). No call content is stored.
- **LiveKit tokens:** room-scoped, 15 min, minimal grants, `canPublishData` on only for in-call chat (ADR-0015; receivers validate, size-limit and rate-limit every packet); key and secret only from the environment.
- **Secrets and config:** read environment variables in one config module, validate with Zod, fail fast. Never log tokens, passwords or secrets (redact).
- **CORS:** only the app origin and the dev origin.
- Add an audit event for sign-in, register, room create, join, leave, remove and end.
