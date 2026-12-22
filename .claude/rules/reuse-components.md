# Reuse existing components

Before building any UI that shows something the app already shows somewhere else, find and reuse that component and its helpers. Do not make a look-alike.

- **Subtitles, questions and answers** (call window, chat cards, history, previews, share): reuse `SubtitleRow`, `AnswerEntry` / the `answer-glass` surface, `Markdown`, `questionUnits.ts`, `subtitleCard.ts` helpers. Answers are Markdown with line breaks: never flatten, split, or cut them into pieces; one answer is one block.
- **Search first:** grep for the feature's words (`Answer`, `Subtitle`, `Markdown`) and read the existing component before writing new markup. If it needs a small change to fit (a prop, a split of a big component), change it, do not copy it.
- **Data that crosses a boundary** (chat card, API, history) must keep what the existing view needs to render it the same way (line breaks, speaker kind). Add a test that renders the real view from the real data.
- Show the source (microphone, screen) as the existing icon only, never as extra words.
- When two screens show the same thing, one change must fix both. If you cannot make that true, say why in the report.
