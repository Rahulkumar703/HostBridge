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

/** Sound bars that breathe slowly: someone is being heard. */
export function ListeningIcon() {
  return (
    <span className="flex animate-pulse motion-reduce:animate-none">
      <Svg>
        <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3" />
      </Svg>
    </span>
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

export function GlobeIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </Svg>
  );
}

export function ForwardIcon() {
  return (
    <Svg>
      <path d="M9 6l6 6-6 6" />
    </Svg>
  );
}

export function ReloadIcon() {
  return (
    <Svg>
      <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5" />
    </Svg>
  );
}

export function HomeIcon() {
  return (
    <Svg>
      <path d="M4 11l8-7 8 7M6 10v10h12V10" />
    </Svg>
  );
}

/** Three dots in a row (a "more actions" menu). */
export function MoreIcon() {
  return (
    <Svg>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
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

/** One person: a speaker's voice (as opposed to a shared screen's sound). */
export function PersonIcon() {
  return (
    <Svg>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </Svg>
  );
}

export function PlusIcon() {
  return (
    <Svg>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function ArrowDownIcon() {
  return (
    <Svg>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </Svg>
  );
}

export function TrashIcon() {
  return (
    <Svg>
      <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
    </Svg>
  );
}

export function DownloadIcon() {
  return (
    <Svg>
      <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14" />
    </Svg>
  );
}

export function PencilIcon() {
  return (
    <Svg>
      <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />
      <path d="M14.5 6.5l3 3" />
    </Svg>
  );
}

export function CloudIcon() {
  return (
    <Svg>
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.5a3.8 3.8 0 0 1-.5 7.5z" />
    </Svg>
  );
}

/** A computer: things that run on this PC. */
export function ComputerIcon() {
  return (
    <Svg>
      <rect x="3" y="4" width="18" height="12" rx="2.5" />
      <path d="M8 20h8M12 16v4" />
      <path d="M9 10h6" />
    </Svg>
  );
}

/** A box with an arrow leaving it: opens a page in the browser. */
export function ExternalLinkIcon() {
  return (
    <Svg>
      <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </Svg>
  );
}

/** Back into the window: the arrow of `ExternalLinkIcon` the other way. */
export function AttachIcon() {
  return (
    <Svg>
      <path d="M17 13h-6V7M11 13l9-9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </Svg>
  );
}

export function RefreshIcon() {
  return (
    <Svg>
      <path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" />
    </Svg>
  );
}

/** An envelope: the email field. */
export function MailIcon() {
  return (
    <Svg>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M4 8l8 5.5L20 8" />
    </Svg>
  );
}

/** An arrow entering a door: join or sign in. */
export function LogInIcon() {
  return (
    <Svg>
      <path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M4 12h10M10.5 8.5L14 12l-3.5 3.5" />
    </Svg>
  );
}

/** An arrow leaving a door: sign out. */
export function LogOutIcon() {
  return (
    <Svg>
      <path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10M10 12h10M16.5 8.5L20 12l-3.5 3.5" />
    </Svg>
  );
}

/** A person with a plus: create an account. */
export function UserPlusIcon() {
  return (
    <Svg>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3 20a7 7 0 0 1 11-5.7M18 14v6M15 17h6" />
    </Svg>
  );
}

/** A person with a minus: remove someone from the room. */
export function UserMinusIcon() {
  return (
    <Svg>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3 20a7 7 0 0 1 11-5.7M15 17h6" />
    </Svg>
  );
}

/** A hash sign: the room code field. */
export function HashIcon() {
  return (
    <Svg>
      <path d="M9 4L7.5 20M16.5 4L15 20M4.5 9h16M3.5 15h16" />
    </Svg>
  );
}

/** A magnifying glass: search. */
export function SearchIcon() {
  return (
    <Svg>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </Svg>
  );
}

/** An app window: the Window settings page. */
export function WindowIcon() {
  return (
    <Svg>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 9h18M7 6.5h.01M10 6.5h.01" />
    </Svg>
  );
}

/** A keyboard: the Key mapping settings page. */
export function KeyboardIcon() {
  return (
    <Svg>
      <rect x="3" y="6" width="18" height="12" rx="3" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </Svg>
  );
}

/** A circled "i": the About settings page. */
export function InfoIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.5h.01" />
    </Svg>
  );
}

export function CheckCircleIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l3 3 5-6" />
    </Svg>
  );
}

export function AlertIcon() {
  return (
    <Svg>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18v.1" />
    </Svg>
  );
}

/** A crown: the host's own controls. */
export function CrownIcon() {
  return (
    <Svg>
      <path d="M4 17 3 7l5 4 4-6 4 6 5-4-1 10z" />
      <path d="M5 20h14" />
    </Svg>
  );
}

/** Two sliders: options you can change now (call options, one video's quality). */
export function SlidersIcon() {
  return (
    <Svg>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </Svg>
  );
}

/** A phone handset: voice call. */
export function PhoneIcon() {
  return (
    <Svg>
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z" />
    </Svg>
  );
}

/** The favourites of the browser's home page: simple drawn marks, nothing is fetched. */
export function ChatGptMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-8" fill="none" stroke="#10a37f">
      {[0, 60, 120, 180, 240, 300].map((turn) => (
        <path
          key={turn}
          d="M12 3.2a3.6 3.6 0 0 1 3.6 3.6v5.4l-3.6 2.1"
          transform={`rotate(${turn} 12 12)`}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

export function YouTubeMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-8">
      <rect x="1.5" y="5" width="21" height="14" rx="4" fill="#f03" />
      <path d="M10 9l5.5 3-5.5 3z" fill="#fff" />
    </svg>
  );
}

export function ClaudeMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-8" fill="none" stroke="#d97757">
      <path
        d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3L5.3 18.7M8.4 3.2l7.2 17.6M20.8 8.4L3.2 15.6"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BellIcon() {
  return (
    <Svg>
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}
