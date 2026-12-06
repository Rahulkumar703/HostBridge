import type { ReactNode } from 'react';
import appIcon from '../assets/app-icon.png';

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

export function MicIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      {off && <path d="M4 4l16 16" />}
    </Svg>
  );
}

/** A speaker with sound waves; `off` shows it slashed (all incoming sound muted here). */
export function SpeakerIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      {!off && <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
      {off && <path d="M4 4l16 16" />}
    </Svg>
  );
}

export function CameraIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <rect x="3" y="6" width="12" height="12" rx="3" />
      <path d="M15 10l6-3v10l-6-3" />
      {off && <path d="M3 3l18 18" />}
    </Svg>
  );
}

export function PhoneDownIcon() {
  return (
    <Svg>
      <path d="M3 14c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.5a11 11 0 0 0-7 0V15l-3 1.5z" />
    </Svg>
  );
}

export function VideoPlusIcon() {
  return (
    <Svg>
      <rect x="3" y="6" width="12" height="12" rx="3" />
      <path d="M15 10l6-3v10l-6-3M9 10v4M7 12h4" />
    </Svg>
  );
}

/** The app's logo: the same picture as the app icon (a small copy bundled with the UI). */
export function LogoMark() {
  return (
    <img
      src={appIcon}
      alt=""
      width={36}
      height={36}
      draggable={false}
      className="h-9 w-9 rounded-xl"
    />
  );
}

export function ScreenIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <rect x="3" y="4" width="18" height="12" rx="2.5" />
      <path d="M8 20h8M12 16v4" />
      {off && <path d="M9 10l3-3 3 3M12 7v6" />}
    </Svg>
  );
}

export function GearIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </Svg>
  );
}

/** An eye; `off` draws a slash through it (password is currently visible). */
export function EyeIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </Svg>
  );
}

export function CloseIcon() {
  return (
    <Svg>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function ShieldIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
      {off && <path d="M4 4l16 16" />}
    </Svg>
  );
}

export function UsersIcon() {
  return (
    <Svg>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17 14.5c2.4 0 4 1.8 4 4.5" />
    </Svg>
  );
}

/** A speech bubble: the chat toggle. */
export function ChatIcon() {
  return (
    <Svg>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" />
      <path d="M8.5 8.5h7M8.5 11.5h4" />
    </Svg>
  );
}

/** A captions badge: the subtitles toggle. */
export function CaptionsIcon() {
  return (
    <Svg>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7.5 10.5h3M7.5 14h2M13.5 10.5h3M12.5 14h4" />
    </Svg>
  );
}

/** A paper plane: send a chat message. */
export function SendIcon() {
  return (
    <Svg>
      <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />
    </Svg>
  );
}

/** A smiling face: opens the emoji picker. */
export function SmileIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </Svg>
  );
}

export function CopyIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="9" width="11" height="11" rx="2.5" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ExpandIcon({ shrink = false }: { shrink?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shrink ? (
        <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      ) : (
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      )}
    </svg>
  );
}

export function LockIcon({ open = false }: { open?: boolean }) {
  return (
    <Svg>
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d={open ? 'M8 11V8a4 4 0 0 1 7.5-2' : 'M8 11V8a4 4 0 0 1 8 0v3'} />
    </Svg>
  );
}

export function BackIcon() {
  return (
    <Svg>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}

/** Small line icons for the window's own title bar buttons (12 px, thin strokes). */
function TitleSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className="h-3 w-3"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function MinimizeIcon() {
  return (
    <TitleSvg>
      <path d="M2 6h8" />
    </TitleSvg>
  );
}

export function MaximizeIcon() {
  return (
    <TitleSvg>
      <rect x="2" y="2" width="8" height="8" rx="1" />
    </TitleSvg>
  );
}

export function RestoreIcon() {
  return (
    <TitleSvg>
      <rect x="2" y="3.5" width="6.5" height="6.5" rx="1" />
      <path d="M4 3.5V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-.5" />
    </TitleSvg>
  );
}

export function TitleCloseIcon() {
  return (
    <TitleSvg>
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </TitleSvg>
  );
}

/** A pushpin, used to pin a person's video to the big tile. `off` = slashed (unpin). */
export function PinIcon({ off = false }: { off?: boolean }) {
  return (
    <Svg>
      <path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7" />
      {off && <path d="M4 4l16 16" />}
    </Svg>
  );
}
