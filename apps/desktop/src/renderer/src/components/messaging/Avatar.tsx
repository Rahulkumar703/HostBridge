import { memberInitials } from '@hostbridge/shared';

/** A round avatar with the first letter of a name (no images: the CSP allows none). */
export function Avatar({
  name,
  size = 'md',
  online,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  /** Adds a filled dot (online) or a ring (offline). Say it in words next to it as well. */
  online?: boolean | undefined;
}) {
  const box =
    size === 'sm'
      ? 'h-8 w-8 text-sm'
      : size === 'lg'
        ? 'h-24 w-24 text-5xl short:h-16 short:w-16 short:text-3xl'
        : 'h-10 w-10 text-base';
  return (
    <span
      aria-hidden
      className={`relative grid shrink-0 place-items-center rounded-full border border-line bg-accent/15 font-semibold text-accent ${box}`}
    >
      {name.trim().slice(0, 1).toUpperCase() || '?'}
      {online !== undefined && (
        <span
          data-testid="online-mark"
          data-online={online}
          className={`presence ${online ? 'presence-on' : ''}`}
        />
      )}
    </span>
  );
}

/** A small gold count badge ("99+" at most). Shape and number, never colour alone. */
export function CountBadge({ label }: { label: string }) {
  if (!label) return null;
  return (
    <span
      aria-hidden
      className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-accent-ink"
    >
      {label}
    </span>
  );
}

/** Up to three overlapping initials for the members of a room chat. */
export function AvatarStack({
  names,
  size = 'md',
}: {
  names: readonly string[];
  size?: 'sm' | 'md';
}) {
  const box = size === 'sm' ? 'h-7 w-7 text-[0.65rem]' : 'h-8 w-8 text-xs';
  const shown = names.slice(0, 3);
  return (
    <span aria-hidden className="flex shrink-0 items-center -space-x-2.5 pr-1.5">
      {shown.length === 0 && (
        <span
          className={`grid place-items-center rounded-full border border-line bg-accent/15 font-semibold text-accent ${box}`}
        >
          ?
        </span>
      )}
      {shown.map((name, i) => (
        <span
          key={`${i}-${name}`}
          className={`grid place-items-center rounded-full border border-line bg-bg font-semibold text-accent ring-2 ring-bg ${box}`}
        >
          {memberInitials(name)}
        </span>
      ))}
    </span>
  );
}
