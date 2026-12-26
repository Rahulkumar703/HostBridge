# ADR-0037: Line breaks, Markdown and formatted paste in chat

- **Status:** accepted
- **Date:** 2026-12-25

## Context

**[original request, yours]** "in chat line break is not supported also markdown should be suported if copy pasted from gpt it should inherit the md style coming". Chat text lost its line breaks when it was cleaned (ADR-0015, ADR-0025), and was shown as plain text.

## Decision

**[decision]**

1. A message is Markdown text. Cleaning keeps line breaks and tabs; all other control characters still go.
2. Both chats use the existing `Markdown` view (the one of saved answers), now also with nested lists, numbered lists that go on, quotes, dividers and struck text. It builds React elements, never HTML. Links stay plain words with their address in brackets, so nobody is misled and nothing opens by accident.
3. **Paste:** ChatGPT's own Copy button puts Markdown in the clipboard, which is used as it is. Text selected with the mouse comes as HTML; `pasteMarkdown.ts` reads it (parsed without running or loading anything) and inserts Markdown. Ctrl+Shift+V pastes plain text, Ctrl+Z takes a paste back.
4. In-call messages may have 2000 characters (was 500), like direct messages, so an answer fits. The packet limit grew from 2048 to 8192 bytes, the server's request limit for messages from 4096 to 8192 bytes. A paste that is too long says so.
5. Subtitle cards made from saved history hold only what was said; the "Question" lines of old answers are gone, and so are the "answers" counts in the lists. Cards already sent with answers still show them.

## Alternatives

- A Markdown library: a new dependency for something the app already has.
- A rich text editor for writing: much larger; what is sent would still be Markdown.

## Consequences

- **Needs a server update:** an older server removes the line breaks of stored messages and refuses in-call messages over 500 characters (they arrive live but are not saved).
- Version 1.7.2 and older drop in-call messages over 500 characters, and show the others without line breaks.
- The phone app keeps line breaks after its next build, but shows Markdown signs as they are.
- A message is limited in depth (8) and the parser was tested with hostile text (under 1.5 seconds for nine worst cases together).

## Addendum: formatting shown while writing (2026-12-25)

**[original request, yours]** "can we show md insted of **asd**- bold preview deirctly in inputs aslo".

**[decision]** Both message boxes are now one component, `MessageInput.tsx`. A normal text box cannot show formatting, so it is an editable area that accepts text only (`contenteditable="plaintext-only"`).

1. The message stays Markdown; that is what is sent and copied. The box is drawn from it: signs are hidden, words are bold, italic, struck, code or a heading, and `- ` is a bullet. `messageMarkup.ts` holds the rules and uses the patterns of the chat view, so both agree on what is bold.
2. The app makes every change itself (typing, deleting, pasting, undo). The browser gives no range for the delete keys in a text-only box, so `eraseRange` finds it. Deleting the last bold letter takes the hidden signs with it; Backspace at the start of a bullet makes it a normal line.
3. Code blocks, tables and links keep their signs in the box; they are shown formatted after sending.

**Alternatives:** an editor library (new, large dependency); a preview above the box (takes room in a small window).

**Consequences:** undo is our own (200 steps, a typed word is one step, sending clears it). Composed letters (some languages) are changed by the browser and taken over when finished. Text cannot be dragged out of the box. The phone app still shows the signs.
