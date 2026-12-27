import type { ReactNode } from 'react';

/** One placeholder slab; the shared glass sweep comes from `skeleton-glass` (index.css). */
function Slab({ className }: { className: string }) {
  return <div aria-hidden="true" className={`skeleton-glass ${className}`} />;
}

/** Announced wrapper: one status role per skeleton, slabs hidden from screen readers. */
function Frame({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Generic settings page (My rooms, Keyboard shortcuts): a note line then rows of the same height as real rows. */
export function SettingsPageSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-3">
      <Slab className="h-3 w-32 !rounded-full" />
      {Array.from({ length: 4 }, (_, i) => (
        <Slab key={i} className="h-12 w-full !rounded-field" />
      ))}
    </Frame>
  );
}

/** Servers section: a note line, then two columns of server tiles and the + tile. */
export function ServerSettingsSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-3">
      <Slab className="h-3 w-2/3 !rounded-full" />
      <div className="grid grid-cols-2 gap-2">
        <Slab className="h-28 !rounded-card" />
        <Slab className="h-28 !rounded-card" />
        <Slab className="h-28 !rounded-card" />
      </div>
    </Frame>
  );
}

/** Speech engine: the two engine cards. */
export function SubtitleEngineSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid grid-cols-2 gap-2">
      <Slab className="h-24 w-full !rounded-card" />
      <Slab className="h-24 w-full !rounded-card" />
    </Frame>
  );
}

/** Subtitle models: model cards with icon, title and size, description, status pill and button. */
export function SubtitleModelsSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-2">
      {Array.from({ length: 1 }, (_, i) => (
        <div
          key={i}
          className="row-glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-field p-3"
        >
          <Slab className="size-8 shrink-0 !rounded-full" />
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Slab className="h-4 w-44 max-w-full !rounded-full" />
            <Slab className="h-3 w-3/4 !rounded-full" />
          </div>
          <Slab className="h-6 w-20 shrink-0 !rounded-full" />
          <Slab className="size-8 shrink-0 !rounded-full" />
        </div>
      ))}
    </Frame>
  );
}
