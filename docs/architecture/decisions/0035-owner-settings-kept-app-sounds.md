# ADR-0035: Owner settings are kept after a call, and app sounds

Status: Accepted 2026-12-25 (built, uncommitted; the running test server still needs the update below)
Date: 2026-12-25
Requirements / decisions: D-09, ADR-0009 (room rules), ADR-0015 (closed chat), ADR-0029 (quiet by default)

## Context

You asked for three things: no admin controls in Settings > My rooms (the call already has them), admin settings that are still there after leaving the call, and sounds for calls and reconnecting with a switch.

"Lock room" and "Lock chat" were already saved with the room. "Turn off mics", "Turn off cameras" and the same switches for one person were not: they changed only the people who were in the call at that moment. Anyone who left and came back had their microphone again, and the switches showed "Allowed".

## Decision

**[decision, yours]**

1. My rooms only lists the rooms, with Join, End and History. The admin controls are in the call (crown button).
2. All admin settings belong to the room and stay until you change them or the room ends.
3. One switch, Settings > Alerts & sounds > "App sounds", for all sounds of the app.

**[decision, made for you]**

4. The room remembers "mics off" and "cameras off" (`rooms.mics_off`, `rooms.cameras_off`), and a choice for one person (`room_participants.mic_allowed`, `camera_allowed`; empty means "follow the room"). A choice for one person wins over the room. Using the switch for everyone clears the choices for single people.
5. The room token already carries these limits, and the join message from LiveKit applies them again, in case the token is older than the last change. The owner is never limited.
6. When nothing is left that a person may send, the server switches sending off for them. LiveKit reads an empty list as "everything allowed", so before this a person with microphone and camera off got both back once three people were sharing.
7. **App sounds are off at first**, because of your rule that nothing may break the quiet use by default (ADR-0029). This includes the reconnecting beep, which used to play always. Sounds: ringing while someone calls you (one short sound if you are already in a call), a tone while you wait for the person you called, and the beeps for connection lost, connection back and someone else dropping out. They are made on this PC and never sent into the call.

**[decision, yours]**

8. Recent rooms on the start screen have no X any more. A room you made is ended in My rooms, which also takes it off the start screen. Rooms other people made leave the list by themselves when they end.

## Consequences

- **Server update needed.** The database gets four columns (migration `0007_room_media_rights`; nothing is deleted or rewritten). Until the server is updated, the app works as before, without remembering microphones and cameras.
- **Guests:** a guest is a new person at each join (ADR-0013), so a choice for one guest ends when they leave. "Turn off mics" for everyone also counts for guests who come back.
- To unlock a room or remove someone you have to be in the call.
- With the window hidden, ringing also needs "Check for calls while hidden".
- The phone app shows the saved switches for everyone; its sounds did not change.

## Alternatives

- Save the settings in the app: rejected, the server has to enforce them, also for people who join later.
- Set them again when the owner joins: rejected, people who join before the owner would have their microphone.
- Sounds on by default: rejected for ADR-0029; it is one line to change (`DEFAULT_ALERT_PREFS`).
