# HostBridge user guide

_Written 2026-12-27. It describes version 1.9.0. In 1.8.1, separate windows and locking in full window are missing, captions are called subtitles, and some settings start off that are now on. In 1.7.2 the browser and ChatGPT are missing, and some settings have other names or places. Your version is under **Settings > About & updates**._

HostBridge is a Windows app for voice calls, video calls, screen sharing and messages. This guide is for people who use it. To run the code or a server, see the [setup guide](development/SETUP.md).

**Contents:** [Install](#1-install) · [Sign in](#2-sign-in-or-join-as-a-guest) · [Rooms](#3-rooms) · [In a call](#4-in-a-call) · [Share your screen](#5-share-your-screen) · [Captions](#6-captions) · [Browser and ChatGPT](#7-browser-and-chatgpt) · [Messages](#8-messages-and-direct-calls) · [Admin controls](#9-admin-controls-room-owner) · [The window](#10-the-window) · [Shortcuts](#11-shortcuts) · [Settings](#12-settings) · [Privacy](#13-privacy) · [Problems](#14-problems-and-fixes)

## 1. Install

1. Open the [latest release](https://github.com/Rahulkumar703/HostBridge/releases/latest) and download `HostBridge-Setup-<version>.exe`.
2. Run it. HostBridge is added to the Start Menu. Releases up to 1.9.0 are not signed, so Windows may show a warning. Only continue with a file from the page above.
3. Connect to your group's server. Ask the person who runs it what you need. For a server on Tailscale, install [Tailscale](https://tailscale.com/download) and join their network first.
4. If they gave you an address, open **Settings > Server**, add it, choose it and restart the app.

**The app has no taskbar button and no tray icon.** Press `Ctrl + \` to hide or show it, or open it again from the Start Menu.

**Updates:** the app looks for updates by itself. A dot on the button at the top right means one is ready. Open **Settings > About & updates**, download it, then choose **Restart and update**.

## 2. Sign in or join as a guest

| | With an account | As a guest |
|---|---|---|
| Join a room with a code | Yes | Yes |
| Create rooms and control them | Yes | No |
| Messages and direct calls | Yes | No |
| Chat in a call is saved | Until the room closes | No |

- **Account:** choose **Sign in to create rooms**, then **Create an account**. You need a name, an email and a password of at least 10 characters.
- **Guest:** type your name and the room code, then **Join**.

## 3. Rooms

- **Create:** press **Create room**. You are in the call at once.
- **Invite:** click the copy button next to the room code. It copies an invite link. The link opens HostBridge with the code filled in; the other person still has to press **Join**. You can also just tell them the code.
- **Join:** type the 10-character code and press **Join**. Codes never contain 0, 1, I, L or O.
- **Come back:** rooms you joined by code show under **Recent rooms**.
- **Your own rooms:** **My rooms** lists the ones still open. Join one, end it, or see its saved captions.

**Limits:** 8 people in a room, 3 sharing a screen at once. By default you can have 3 rooms open.

**When a room ends:** 2 hours after the last person leaves, or 24 hours after it was made. Each time the owner joins, the 24 hours start again, up to 7 days in total. The owner can end it at any time.

## 4. In a call

**The bar at the bottom** hides when you do not move the mouse:

| Button | What it does |
|---|---|
| Microphone, Camera | On or off |
| Share | Share a screen or window |
| Sound | Mutes the call for you only |
| Options | Devices, what gets captions, video quality |
| Leave | Leaves the call. The room stays open for the others |

**The buttons at the top:**

| Button | What it does |
|---|---|
| Shield | Shows if the window is hidden from screen share. Click for the setting |
| Lock | Hides every button, name and panel, and nothing comes back on hover. What you look at stays the same. Click the lock in the title bar to return |
| Captions | Captions on or off |
| Globe | Opens the browser |
| People, Chat | Opens the side panel |
| Crown | Admin controls (room owner only) |
| Gear | Settings |

**Full window and lock are two things.** You can use one, or both together:

| | What you see |
|---|---|
| Full window | The person, screen or website you chose fills the window. The buttons still come when you move the mouse |
| Lock | The usual view, without any buttons, names or panels |
| Both | Only that person, screen or website: no title bar either. The way back shows for 4 seconds: `Ctrl + L` or `Esc`. A small sign stays while your microphone, camera or screen share is on |

**Video**

- **Pin** someone (point at their tile) to put them in the main area.
- **Zoom** into a video by pinching on the touchpad, up to 500%. Drag to move. Double-click or press **Reset zoom** to end.
- Slow internet or a busy PC? Lower the quality under **Options**.

**Chat:** `Enter` sends, `Shift + Enter` starts a new line. The paper clip holds emoji and saved captions.

## 5. Share your screen

1. Press **Share**.
2. Pick an entire screen or one app window.
3. **Share computer sound** is on at first. Everyone watching then hears what plays on your PC. Turn it off if you do not want that.
4. Press the button again to stop.

**Watching:** a short notice tells you when someone starts. Click their tile to see their screen, click again to hide it. You can watch 2 at a time; opening a third closes the one you opened first.

**HostBridge itself does not show in your share.** That is on by default, see [The window](#10-the-window).

## 6. Captions

Captions show what is said as captions over the picture. Only you see the captions, but others in the call are told that you turned captions on: a line in the chat and an icon next to your name.

**First time:** open **Settings > Captions** and download the speech model. Then press the captions button in a call, or `Ctrl + Shift + S`.

**What gets captions** (Settings > Captions, or Options in a call). Choose any of the four:

- **Me: Microphone** (off at first): your own voice.
- **Me: Screen** (off at first): the sound this PC plays, like a video or a meeting. You do not have to share your screen.
- **Others: Microphone** and **Others: Screen** (on at first): what other people say, and the sound of a screen they share.

A small microphone or screen icon shows while someone is being heard and the words are not there yet.

**What does the work** (choose one; its options show under it, and choosing the cloud asks for a key first):

| | On this PC | Cloud (AssemblyAI) |
|---|---|---|
| Privacy | Sound stays on your PC | Call sound, with other people's voices, goes to AssemblyAI |
| Cost | Free | Free credit first, then it costs money |
| Needs | A download, and about 260 MB more memory | Your own key |
| Language | English | Several, with English and Hindi |

**Move the captions** by dragging them, or click them and use the up and down arrow keys.

**Copied and saved from the start** (both can be turned off in **Settings > Captions**):

- **Auto copy finished lines:** each finished line goes to the clipboard, and replaces what you copied before.
- **Save captions on this PC:** for rooms you own and for direct calls. They are encrypted, kept for up to 24 hours, and deleted when the room ends. Others in the call are told in the chat.

If you used an older version and changed a captions setting there, your own choices stay.

Find saved captions with **History** in **My rooms**, where you can search, copy, export, share or delete them.

Tell people before you save their words or send their voices to a cloud service.

## 7. Browser and ChatGPT

Press the globe in a call to open a website inside HostBridge. The call goes on, and captions show over the page. Other people do not see your browser.

- The home page has a search box, ChatGPT, YouTube and Claude.
- **Full window** makes the page fill the app. Move the mouse to the top edge for the address bar, and to the bottom edge for the call buttons. With the lock in the title bar only the website is left; `Ctrl + L` or `Esc` unlocks.
- **In its own window:** press the button with the arrow in the browser's bar. See [Separate windows](#separate-windows).
- Websites keep you signed in. To sign out of all of them, use **Settings > Browser > Clear browser data**.

**Send captions to ChatGPT** (off at first)

1. Open ChatGPT in the browser and sign in.
2. Turn on captions.
3. Press the **ChatGPT** button in the browser's bar and read the notice.

Finished sentences then go to ChatGPT as messages. It waits while ChatGPT answers, and never sends over text you have typed yourself. Everything that gets captions is sent, also your own voice if you chose it for captions. The **ChatGPT** button is the only switch.

**Send a screenshot:** `Ctrl + Alt + Enter` sends a picture of the screen your mouse is on, without HostBridge in it. ChatGPT must be open in the browser. Check what is on that screen first.

> **Before you turn this on:** other people's words go to OpenAI on your account, and HostBridge does not tell them that (only that captions are on). Ask them first. OpenAI limits automated use of its website, so this could put your account at risk.

## 8. Messages and direct calls

You need an account.

- **Start a chat:** type a name in **Find or start a conversation**. People who turned off **Let others find me** are found only by their exact email.
- **Write:** `Enter` sends, `Shift + Enter` starts a new line. Bold, lists and code keep their formatting, also when you paste them.
- **Paper clip:** emoji, and saved captions to send. In a chat with a person it offers the captions of your calls with them; in a room's chat, those of that room.
- **Call:** use the phone or camera button at the top of the chat.
- **More:** open the menu of a message to copy, forward, select or delete it. **Delete for me** hides it on this PC. **Delete for everyone** works only for your own messages and cannot be undone.

**Ticks on your messages:** one is sent, two is delivered, two golden ones is read.

**Incoming calls** show a popup while the window is open. **While HostBridge is hidden you do not notice a call.** To be told, turn on **Also when HostBridge is hidden** in **Settings > Alerts & sounds**. Ringing is off at first too; turn on **App sounds** there.

## 9. Admin controls (room owner)

Press the crown in a call.

| Control | What it does |
|---|---|
| Lock room | Nobody new can join, except you |
| Lock chat | Only you can write |
| Turn off mics, Turn off cameras | For everyone in the room |
| Microphone or camera next to a name | For that person only |
| Remove | Takes the person out of the call |

- A removed person can come back unless the room is locked. **Lock the room first.**
- The settings stay with the room, also after everyone has left.
- To close the room for everybody, use **End** in **My rooms**.

## 10. The window

All of this is under **Settings > Window & privacy**.

- **Hide from screen share** (on at first): other people cannot see HostBridge in a screen share or recording. The shield is green when hidden, red when visible. It does not stop someone from taking a photo of your screen.
- **Always on top** (on at first): stays above other windows.
- **See through the window:** from solid down to 30%. If the browser is in its own window, this is for both windows.
- **Click through the window:** the mouse uses the window behind. To get your clicks back, press `Ctrl + Alt + T` or start HostBridge again from the Start Menu.
- **Plain panels** (on at first): solid panels in every window, easier to read. Turn it off for frosted glass.

### Separate windows

The captions and the browser can each have a small window of their own. Press the small arrow beside the captions, or the one in the browser's bar. To put it back, press the arrow at the captions, or the minimize sign in the browser window.

- **Captions:** only the words, on a see-through background. Drag them anywhere. They come up when someone speaks and go when nobody does; you can also put them back in **Settings > Captions**.
- **Browser:** drag it by its top bar and resize it at the edges. The buttons there lock it (no address bar), put it back into HostBridge, or close it. Point at the globe in its bar to read which website it is. The bar also shows if your microphone, camera or screen share is on, and if this window is hidden from screen share.
- **They follow HostBridge.** **Hide from screen share** and **Plain panels** in **Settings > Window & privacy** are for every window, and so is the shield. **Always on top** is for HostBridge and the browser; captions always stay on top.
- **The window shortcuts work on HostBridge and the browser together:** hide, move, more solid or transparent, and click through. Only the size shortcut is for HostBridge alone.
- `Ctrl + \` hides the captions too. If you minimize HostBridge instead, these windows stay; `Ctrl + \` then hides them.

**Screenshots:** HostBridge can be in the way of the Windows snipping tool. `Ctrl + Alt + P` lowers it for 30 seconds.

**Hiding is not leaving.** After `Ctrl + \` the call goes on, and your microphone and camera stay as they were. Closing the window with the X quits the app and ends your call.

Do not use these features to get around exam supervision or workplace monitoring. They are not made for that.

## 11. Shortcuts

Change or turn off each one in **Settings > Keyboard shortcuts**.

**In a call** (HostBridge must be the active window)

| Keys | Action |
|---|---|
| `Ctrl + D` | Microphone on or off |
| `Ctrl + E` | Camera on or off |
| `Ctrl + Shift + S` | Captions on or off |
| `Ctrl + L` | Lock or unlock the view |

**Browser** (works from any app)

| Keys | Action |
|---|---|
| `Ctrl + Alt + U` | Scroll up |
| `Ctrl + Alt + D` | Scroll down |
| `Ctrl + Alt + Enter` | Send a screenshot to ChatGPT |

**Window** (works from any app)

| Keys | Action |
|---|---|
| `Ctrl + \` | Hide or show the window |
| `Ctrl + Alt + C` | Move to the next corner |
| `Ctrl + Alt + S` | Switch size: small, medium, large |
| `Ctrl + Alt + arrow keys` | Move the window, also past the edge of the screen. `Ctrl + Alt + C` brings it back |
| `Ctrl + Alt + =` | More solid |
| `Ctrl + Alt + -` | More transparent |
| `Ctrl + Alt + T` | Click through the window on or off |
| `Ctrl + Alt + P` | Lower the window for a screenshot |
| `Ctrl + Alt + H` | Show or hide the window in screen share. **Off until you turn it on** |

## 12. Settings

| Page | What is there |
|---|---|
| Your account | Name, email, Let others find me, sign out |
| Sound & video | Microphone, speaker, camera, quality when a call starts |
| Captions | What gets captions, speech model or cloud keys, copy and save |
| Browser | Keep the browser loaded, clear its data |
| Window & privacy | Hide from screen share, on top, see through, click through |
| Alerts & sounds | Call popup, notifications, app sounds |
| My rooms | Your open rooms and saved captions |
| Keyboard shortcuts | See, change or turn off each key |
| Server | Which server the app uses |
| About & updates | Version, updates, logs folder |

## 13. Privacy

- Calls go through your group's server. The server does not store sound or video.
- Your account, messages and rooms are stored on that server.
- Captions stay on your PC, unless you choose cloud captions, send them to ChatGPT or share them in a chat.
- The app sends no usage data. Crash reports stay on your PC.

Full list: [Privacy in the README](../README.md#privacy).

## 14. Problems and fixes

| Problem | What to do |
|---|---|
| I cannot find the window | Press `Ctrl + \`, or open HostBridge from the Start Menu |
| `Ctrl + \` does nothing | Another app may use that key. Open HostBridge from the Start Menu and change it in **Settings > Keyboard shortcuts** |
| My clicks go through the window | Press `Ctrl + Alt + T`, or start HostBridge again |
| "Cannot reach the HostBridge service" | Check your internet and that Tailscale is connected, if your group uses it. Look at **Settings > Server**: the server must say Online. If not, ask the person who runs it |
| I cannot join a room | Check the code. The room may have ended, be full (8 people) or be locked |
| I cannot create a room | You may have too many open. End one in **My rooms** |
| I cannot turn on my microphone or camera | The room owner may have turned it off. Otherwise check the device under **Options** and the Windows privacy settings |
| I hear nothing | Check the **Sound** button and the speaker under **Options** |
| There is an echo | Use headphones |
| Captions do not show | Download the speech model in **Settings > Captions**, and check what gets captions |
| ChatGPT asks if you are human | Answer the check on the page. HostBridge cannot do it for you; sending goes on afterwards |
| Captions do not reach ChatGPT | Captions must be on and chatgpt.com open. Empty ChatGPT's message box; text waiting there stops the sending |
| The picture is poor or the PC is slow | Lower the quality under **Options** and close the browser |
| Something else | **Settings > About & updates > Open logs folder**, and send the newest log to the person who helps you |
