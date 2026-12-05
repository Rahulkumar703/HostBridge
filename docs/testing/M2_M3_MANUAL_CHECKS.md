# M2 and M3 manual checks (real hardware, about 30 minutes)

_Written 2026-12-05. Automated tests use synthetic cameras, a synthetic screen and one machine. These checks need **your real hardware**, which only you can do. Tick each row and write what you see if it fails. Setup is the same as `M1_MANUAL_CHECKS.md` unless a row says "installed"._

Install checks use the real installer of version 0.3.x (not `pnpm dev`). Build it with `pnpm build` and the packaging command in `docs/development/SETUP.md`, or use the installer you already have.

| # | Do this | You should see | Result |
|---|---|---|---|
| 1 | **Multi-monitor keys.** With two or more monitors, start a call. Press the window move and resize keys (Settings, Keys shows them) until the window has visited every monitor | The window moves to each monitor, stays fully on screen, and the keys still work after it changes monitor. Different scaling (100% vs 150%) does not break size or position | |
| 2 | **Toggle on another monitor.** Hide the window with the toggle key while it is on monitor 2, then show it | It comes back on the same monitor, in the same place | |
| 3 | **Sleep and unlock.** In a call, lock Windows (Win+L) for 1 minute, unlock. Then repeat with Sleep (wake the PC after 1 minute) | After unlock: the call is still there or shows "Connection lost. Reconnecting..." and recovers within about a minute. After sleep: it recovers or clearly says it could not and lets you join again. The global keys work again after waking. The camera light is off if you left | |
| 4 | **Third-party capture tool (AC for hidden-from-capture).** Start OBS (or the Windows Snipping Tool screen recording, or Teams share). Capture the whole screen while the HostBridge window is visible | HostBridge is **not** in the capture (the area is empty or shows what is behind it). Settings still says "Hidden from screen capture". Note which tool and Windows version | |
| 5 | **Share a real screen and a window.** Share your screen, then a single window, to a second copy of the app | The viewer sees real content within a few seconds; text is readable; the sharer sees the share indicator and a stop button; stopping ends it on both sides | |
| 6 | **Real install (0.3.x).** Run the installer. Look at the Start Menu and the install folder | The app is in the Start Menu with the app icon (not a blank one); it starts from there; the version in Settings, About is the one you installed. The install folder is the one the installer offered | |
| 7 | **Link from the browser.** In a browser, open `hostbridge://join/ABCD-EFGH` (use a real room code) from a page or the address bar | The app opens or comes to the front and **only fills in the room code**. It never joins by itself. If the app was closed, it starts and fills the code | |
| 8 | **Task Manager icon.** Start the installed app, open Task Manager, Details tab and the Processes tab | The app shows as HostBridge with its own icon, not as a system process. No process poses as a Windows component | |
| 9 | **Click-through with a real mouse.** Settings, turn on click-through (off by default). Move the real mouse over the window and click a window behind it | Clicks go to the window behind. The toggle key turns it off again, always. After a restart it is off again. Turning it on is refused if the toggle key is not set | |
| 10 | **Hidden window in a call.** In a call, hide the window with the toggle key for 2 minutes, then show it | Audio kept going while hidden (the other person heard you). Video tiles come back within 2 seconds. Task Manager showed low CPU while hidden (under 1% is the goal with no call) | |
| 11 | **Real device unplug.** In a call, unplug the USB camera or microphone (or disable it in Device Manager) | A message says the device stopped working; the call goes on. Plugging it back and turning it on works | |
| 12 | **Uninstall cleanup.** Quit the app. Uninstall from Windows Settings, Apps. Then look at the Start Menu, the install folder, `%APPDATA%\HostBridge` and `%LOCALAPPDATA%\Programs` | The shortcut and the install folder are gone. Decide and note: are settings and logs left in `%APPDATA%` (expected: a clear choice was made in `installer.nsh`)? No `hostbridge://` link handler remains (Windows Settings, Default apps, links by protocol) | |

## Notes to send back

- Windows version, number of monitors and their scaling, which capture tool you used.
- Anything that took longer than 10 seconds or looked wrong, with a screenshot if you can. Do not include room codes or passwords.
