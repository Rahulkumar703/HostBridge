# M1 manual checks (about 10 minutes)

_Written 2026-12-02. The automated tests use a synthetic camera and microphone. These checks use **your real devices**, which only you can do. Use headphones, or you will hear an echo (both copies of the app run on one PC)._

## Set up

1. Start Docker Desktop, then in a terminal at the project folder: `pnpm setup:env` (once; it keeps what exists) and `pnpm services:up`.
2. `pnpm build`
3. Start the API in a second terminal: `pnpm dev:api` (leave it running).
4. Start two copies of the app, each in its own terminal:
   ```powershell
   pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-a"
   pnpm --filter @hostbridge/desktop exec electron . --user-data-dir="$env:TEMP\hostbridge-b"
   ```
   The windows are not in the taskbar (by design); use Alt+Tab to switch.

## Checks (tick each; write what you see if it fails)

| # | Do this | You should see | Result |
|---|---|---|---|
| 1 | In window A: type a name, press **New room**, press **Join** | Windows may ask for camera and microphone access the first time. Then your own video tile and "Waiting for others" | |
| 2 | In window B: type another name, type the room code from A, press **Join** | Both windows show two tiles with the right names | |
| 3 | Speak in A (with headphones) | B hears you; the other way round works too | |
| 4 | Look at the tiles | Real video from your camera in both (A's tile shows your face; B's tile shows B's camera, the same camera) | |
| 5 | In A press **Turn microphone off** | The button and the chip show "off"; B stops hearing A | |
| 6 | In A press **Turn camera off**, then on | The tile shows an initial while off; the camera light on your device goes off and on | |
| 7 | **Another app uses the microphone at the same time (AC-04):** open Windows Voice Recorder (or another audio recorder) while the call runs, and record a few seconds | Both the call and the recorder work. If the call or the recorder fails, note which app and its name | |
| 8 | In A press **Leave** | A returns to the join form; B shows "Waiting for others"; your camera light goes off | |
| 9 | Press **Join** in A with an empty name or a short code | The Join button stays disabled; the hint explains the code rule | |
| 10b | While in a call, unplug your USB microphone or camera if you have one (skip otherwise) | A message says the device stopped working and its chip shows "off"; the call goes on | |
| 10 | Stop the API (Ctrl+C in its terminal), then try Join in A | A clear message: could not reach the HostBridge service. No endless retrying | |
| 11 | Design: does it look the way you wanted (black and white, rounded, minimal)? | Tell me what to change | |

## Results

**2026-12-02, reported by you: all checks passed** (checks 1 to 11, including the Voice Recorder check and the design check; you did not list individual notes, and did not say whether the optional unplug check 10b was skipped, so treat the unplug behavior as seen only with test fakes unless you tell me otherwise).

## Afterwards

Close both apps, stop the API (Ctrl+C), then `pnpm services:stop`. Tell me the results (for example "all passed except 7: Voice Recorder stopped the call"). I will record them in `docs/product/ACCEPTANCE_CRITERIA.md` (AC-01 local part, AC-04, AC-17) and in the status file.
