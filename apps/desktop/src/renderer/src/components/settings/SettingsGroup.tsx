import { useId, type ReactNode } from 'react';

/** One titled card of a settings page: rows that belong together, with a line between them. */
export function SettingsGroup({
  title,
  note,
  children,
}: {
  title: string;
  /** One quiet line under the card. */
  note?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-2 short:gap-1.5">
      <h3 id={id} className="px-1 text-sm font-semibold text-accent">
        {title}
      </h3>
      <div className="row-glass grid min-w-0 divide-y divide-line rounded-card px-4 [&>*]:min-w-0">
        {children}
      </div>
      {note && <p className="px-1 text-sm text-muted">{note}</p>}
    </section>
  );
}

/** A row with a name on the left and something small on the right (a value or a button). */
export function SettingsRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 short:py-2">
      <span className="font-medium">{label}</span>
      {/* A button is not cut: its shadow and rim lie outside its box. */}
      <span className="min-w-0 truncate text-right has-[button]:shrink-0 has-[button]:overflow-visible">
        {children}
      </span>
    </div>
  );
}
