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

/** A label line, then a description line (the Toggle text block). */
function TextLines({ title = 'w-40', hint = 'w-64' }: { title?: string; hint?: string }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Slab className={`h-4 ${title} max-w-full !rounded-full`} />
      <Slab className={`h-3 ${hint} max-w-full !rounded-full`} />
    </div>
  );
}

/** A switch row inside its glass container: text on the left, the On/Off pill on the right. */
function SwitchRow({ title, hint }: { title?: string; hint?: string }) {
  return (
    <div className="glass rounded-field px-4">
      <div className="flex items-center justify-between gap-4 py-2">
        <TextLines title={title} hint={hint} />
        <Slab className="h-7 w-16 shrink-0 !rounded-full" />
      </div>
    </div>
  );
}

/** Generic settings tab (My rooms, Key mapping): a note line then rows of the same height as real rows. */
export function SettingsTabSkeleton({ label }: { label: string }) {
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

/** AssemblyAI section: the two engine cards, then the key tiles and the + tile. */
export function SubtitleCloudSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-4">
      <Slab className="h-16 w-full !rounded-card" />
      <Slab className="h-20 w-full !rounded-card" />
      <div className="grid grid-cols-2 gap-2">
        <Slab className="h-28 !rounded-card" />
        <Slab className="h-28 !rounded-card" />
      </div>
    </Frame>
  );
}

/** Key tiles: two columns of tiles with icon, name, state and buttons, then the + tile. */
export function AiKeysSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid grid-cols-2 gap-2 short:gap-1.5">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="row-glass grid gap-2 rounded-card p-3">
          <div className="flex items-start gap-2">
            <Slab className="size-9 shrink-0 !rounded-full" />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <Slab className="h-4 w-3/4 !rounded-full" />
              <Slab className="h-3 w-1/2 !rounded-full" />
            </div>
          </div>
          <Slab className="h-6 w-24 !rounded-full" />
          <Slab className="h-7 w-16 !rounded-full" />
        </div>
      ))}
      <Slab className="min-h-24 !rounded-card" />
    </Frame>
  );
}

/** AI tab: the two default-AI tiles, three switch rows, then the key tiles. */
export function AiSettingsSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-4">
      <div className="grid gap-2">
        <Slab className="h-3 w-24 !rounded-full" />
        <div className="grid grid-cols-2 gap-2">
          <Slab className="h-14 !rounded-card" />
          <Slab className="h-14 !rounded-card" />
        </div>
      </div>
      <SwitchRow title="w-36" hint="w-72" />
      <SwitchRow title="w-40" hint="w-80" />
      <SwitchRow title="w-48" hint="w-64" />
      <div className="grid grid-cols-2 gap-2">
        <Slab className="h-32 !rounded-card" />
        <Slab className="h-32 !rounded-card" />
      </div>
    </Frame>
  );
}

/** Context tab: four labelled text areas, then the buttons. */
export function ContextSettingsSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-4">
      {['h-20', 'h-32', 'h-32', 'h-40'].map((height, i) => (
        <div key={i} className="grid gap-1.5">
          <Slab className="h-3.5 w-3/4 !rounded-full" />
          <Slab className={`${height} w-full !rounded-field`} />
        </div>
      ))}
      <Slab className="h-8 w-28 !rounded-full" />
    </Frame>
  );
}

/** Subtitle models: model cards with icon, title and size, description, status pill and button. */
export function SubtitleModelsSkeleton({ label }: { label: string }) {
  return (
    <Frame label={label} className="grid gap-2">
      {Array.from({ length: 2 }, (_, i) => (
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
