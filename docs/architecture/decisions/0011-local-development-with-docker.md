# ADR-0011: Local development with Docker Compose

Status: Accepted (product decision D-12); the specific images and ports are my proposal
Date: 2026-12-02
Requirements / decisions: D-12, D-07, SEC-12, NFR-01

## Context
You asked to run the database and other external services locally in Docker. Production uses Neon (Postgres) and a self-hosted LiveKit server (D-07).

## Decision
- A Compose file in `infrastructure/` runs **Postgres 18** (`postgres:18.6-trixie`) and **LiveKit server** (`livekit/livekit-server:v1.13.11`). The API and the Electron app run on the host with `pnpm`.
- **Secrets stay out of the repo:** Compose reads a git-ignored `.env`; the repo contains only `.env.example` with placeholders. LiveKit keys are passed with its environment variable, not committed.
- **Ports bound to `127.0.0.1`** wherever the service does not need outside access. LiveKit uses its single UDP media port (7882) and TCP fallback (7881); TURN is off locally.
- **One Postgres driver (`pg`) for Docker and for Neon**, because Neon's serverless driver needs Neon's own proxy and does not work against a plain Postgres container. This replaces `@neondatabase/serverless` in the selection.
- **CI:** type check, lint, unit tests and build run on `windows-latest`. Integration tests that need containers run on a Linux runner (Windows runners do not run Linux containers).
- **Performance measurements** (NFR-01) are taken with the containers idle or stopped, so Docker's memory use does not distort the app's numbers.

## Alternatives considered
- Install Postgres and LiveKit directly on Windows: LiveKit has no first-class Windows setup in its docs; Docker matches production.
- Neon Local in Docker: requires a Neon account and project, so it is not fully local.
- Use Neon cloud for development: network dependency, free-tier compute use, and risk of touching production data.

## Consequences
- Good: reproducible environment, same Postgres major as production, nothing installed on Windows besides Docker Desktop.
- Cost: Docker Desktop must be running (RAM use; this PC has 15.9 GB). Docker Desktop licence terms need a check for your situation.
- Risk: UDP port publishing and `host.docker.internal` on Docker Desktop for Windows must be verified with a real call in M1.

## Verify later
Start Docker Desktop (the daemon was not running when checked). LiveKit connection from the host app to `127.0.0.1:7882`; webhook delivery from the container to the API on the host.
