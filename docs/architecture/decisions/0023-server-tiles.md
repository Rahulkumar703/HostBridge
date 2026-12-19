# ADR-0023: One server, chosen from tiles (replaces the two dropdowns of ADR-0020)

Status: Accepted (user decision 2026-12-19); built
Date: 2026-12-19
Relates to: ADR-0020 (environment selection), ADR-0013 and ADR-0014 (environments and preprod). Note: the user asked for the number 0021, which was already taken, so this is 0023.

## Context
ADR-0020 let the user pick the API address and the LiveKit address separately from dev, preprod and prod, plus one typed address. Calls only work when both belong to the same server, so the split was a trap, and the localhost and prod entries were not useful to users.

## Decision
- (decision) There is one selected server for both the API and LiveKit. Settings > APIs & keys > Servers shows tiles: the built-in server (the address this build was made with, not editable, never removed), the servers the user added, and a "+" tile that opens the shared Dialog "Add a server". The dev and prod entries are no longer shown.
- (decision) Added servers are an address (name or IP, optional API port) validated by the existing `serverAddressSchema` and `customUrls()`: API `http://host:port` (default 8787), LiveKit `ws://host:7880`. At most 10, no duplicates (case-insensitive). The id is `srv-` plus a stable hash of the address.
- (decision) `environment-selection.json` now holds `{ servers: [{id, address}], selectedId }`. Older files migrate on read: the old `customAddress` becomes a saved server and is selected (it used to replace the list); the old `apiId` and `livekitId` collapse to the built-in server. The next save writes only the new shape.
- (decision) Prod builds keep https/wss only: they ignore saved servers and offer no "+" tile.
- (decision) IPC (all through `handle()`): `getEnvironmentState`, `setEnvironmentSelection({serverId})`, `checkServerAddress({address})` (add dialog), `checkServer({serverId})` (tile health, built-in or saved), `addServer({address, force})`, `removeServer({serverId})`, `restartApp`. Without `force`, main checks the address again before saving. `setServerAddress` is removed.
- (decision) Every tile shows Online, Offline or Checking from the health API, with a refresh button. A switch needs a restart ("Restart to apply" dialog). Removing needs a confirmation (shared ConfirmDialog).
- (decision) The Gemini, Groq and Answers pages leave APIs & keys (they move to the AI tab); it keeps Servers and Subtitles (AssemblyAI). AssemblyAI keys use the same tile design with a "+" tile and a dialog.

## Alternatives considered
- Keep two dropdowns: lets the user choose a pair that never works; rejected.
- Free-text address that replaces the built-in one: no way back to the built-in server and no list; rejected.
- Switch at runtime: CSP and token checks depend on the origin; restart is simpler (as in ADR-0020).

## Consequences
- The baked list of ADR-0020 stays in the build, but only the build's own entry is used (as the built-in server).
- A tampered file can only select the built-in server or an address that passes the same validation.
- The CSP `connect-src` still holds exactly the chosen API and LiveKit origins.
