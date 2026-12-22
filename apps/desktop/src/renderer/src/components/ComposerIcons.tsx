import type { ReactNode } from 'react';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** A paperclip: opens the composer popup (emoji, saved subtitles). */
export function PaperclipIcon() {
  return (
    <Svg>
      <path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2" />
    </Svg>
  );
}

/** A captions box: the "Subtitles" tab. */
export function CaptionsIcon() {
  return (
    <Svg>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7 10.5h4M7 14h2M13 14h4M14 10.5h3" />
    </Svg>
  );
}

/** Empty-state picture: a captions box with a clip. Uses currentColor. */
export function EmptySubtitlesArt() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 48"
      className="h-12 w-16 opacity-60"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="6" y="8" width="52" height="34" rx="8" />
      <path d="M16 22h14M16 30h8M34 30h14M36 22h12" />
      <path d="M50 4v10" />
    </svg>
  );
}
