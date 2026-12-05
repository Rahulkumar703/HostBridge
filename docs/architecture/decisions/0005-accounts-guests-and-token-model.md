# ADR-0005: Accounts, guests and token model

Status: Accepted (implemented; guests via D-08). Guests have the same call permissions as signed-in users, see ADR-0013
Date: 2026-12-02
Requirements / decisions: FR-08, SEC-08 to SEC-10, PRIV-03, D-08

## Context
Accounts are required (register, log in, create rooms). You decided guests may join by code or link without an account.

## Decision
- **Accounts:** email and password (Argon2). Access JWT of 15 minutes, rotating refresh token (hash stored, family reuse detection).
- **Guests:** join with a display name only; they get a short-lived guest token bound to one room; no refresh token; identity `guest:<random>`. Only accounts can create rooms.
- **Room access token (LiveKit):** room-scoped, 15 minutes, minimal grants, issued only after the API checks room state, size limit, blocks and rate limits.
- **Custom implementation** with `jose` and `@node-rs/argon2`; no external identity provider.

## Alternatives considered
- Hosted identity (Auth0, Clerk): extra vendor and cost; guest and room-token flows still custom.
- Libraries such as Better Auth or Auth.js: more surface than needed for this flow.
- Accounts only: simpler and safer, but you chose guests.

## Consequences
- Good: small and fully understood; consistent with the requirement.
- Risk: an unauthenticated path exists (guest join). Mitigations: long unguessable codes, rate limits, generic errors, room size limit.
- Email verification and password reset are not designed (Q-09).

## Verify later
Rate-limit thresholds; whether guests may share screens (Q-08 follow-up).
