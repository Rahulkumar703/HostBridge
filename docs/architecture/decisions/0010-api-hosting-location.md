# ADR-0010: Where the API runs

Status: Accepted, hosting deferred 2026-12-05 (for now everything runs on the owner's PC and others join over Tailscale; later API on Vercel, database on Neon, LiveKit on AWS maybe; the LiveKit-on-a-VM assumption is to be revisited then) (option A, Vercel first, chosen by you on 2026-12-02; the API stays portable so option B remains cheap)
Date: 2026-12-02
Requirements / decisions: CON-01, CON-02, D-07, Q-13

## Context
`requirement.md` proposes Vercel for the API. D-07 means you will already run a VM for LiveKit. Vercel's Hobby plan is restricted to non-commercial use (checked in its fair-use guidelines); Hobby function duration is 300 seconds per current docs (older pages say less).

## Options
| Option | For | Against |
|---|---|---|
| **A. Vercel (as in the requirement)** | Easy deploys, free, no server upkeep, separate from the media VM | Non-commercial restriction; stateless (rate limits need Postgres); cold starts; two places to operate |
| **B. Same VM as LiveKit** | One deployment target, in-memory rate limiting possible, no Vercel restriction, LiveKit webhooks stay local | You operate and secure one more process; API and media compete for the VM; an outage takes both |
| **C. A second small VM** | Separation | More cost and upkeep |

## Recommendation
Start with **A** (matches the requirement and keeps the media VM simple). Build the API portable (Hono on plain Node) so moving to **B** is cheap. Revisit if the app becomes commercial or Vercel limits bite.

## Consequences
- Choosing A keeps the Postgres-backed rate limiter and webhook endpoint design in `DATA_ARCHITECTURE.md`.
- Choosing B would let rate limiting use memory and remove the Hobby-plan issue.

## Verify later
Vercel's supported Node versions; Argon2 binary in a function; webhook reachability from the LiveKit VM.
