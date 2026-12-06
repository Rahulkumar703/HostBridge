import { useId } from 'react';

type Props = {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
};

/** Switch with a label and a one-line description. State is shown by words (On/Off) and knob position. */
export function Toggle({ label, description, checked, onChange, disabled = false }: Props) {
  const labelId = useId();
  const descId = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <div id={labelId} className="font-medium">
          {label}
        </div>
        {description ? (
          <div id={descId} className="text-sm break-words text-muted">
            {description}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-1 py-1 pr-3 text-sm font-semibold disabled:opacity-40 ${
          checked
            ? 'border-(--accent-glass-border) bg-(image:--accent-glass) text-accent-ink shadow-(--shadow-accent-glass)'
            : 'border-(--glass-border) bg-white/5 text-muted shadow-(--shadow-glass-rim)'
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-5 w-5 rounded-full bg-fg transition-transform ${
            checked ? 'translate-x-0' : 'translate-x-0 ring-2 ring-inset ring-line'
          }`}
        />
        <span>{checked ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}
