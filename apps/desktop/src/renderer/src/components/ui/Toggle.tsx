import { useId, type AriaAttributes } from 'react';

type Props = {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
};

type SwitchProps = Pick<Props, 'checked' | 'onChange' | 'disabled'> &
  Pick<AriaAttributes, 'aria-label' | 'aria-labelledby' | 'aria-describedby'>;

/** The switch itself: On/Off in words, knob position and colour. Give it a name with an aria prop. */
export function Switch({ checked, onChange, disabled = false, ...aria }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      {...aria}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex shrink-0 items-center gap-2 rounded-full text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
    >
      <span className={checked ? 'text-fg' : 'text-muted'}>{checked ? 'On' : 'Off'}</span>
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors ${
          checked
            ? 'border-(--accent-glass-border) bg-(image:--accent-glass) shadow-(--shadow-accent-glass)'
            : 'border-(--glass-border) bg-white/5 shadow-(--shadow-glass-rim)'
        }`}
      >
        <span
          className={`size-5 rounded-full shadow-raised transition-transform ${
            checked ? 'translate-x-5 bg-accent-ink' : 'translate-x-0 bg-fg'
          }`}
        />
      </span>
    </button>
  );
}

/** Switch with a label and a one-line description. */
export function Toggle({ label, description, checked, onChange, disabled = false }: Props) {
  const labelId = useId();
  const descId = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3 short:py-2">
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
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-labelledby={labelId}
        {...(description ? { 'aria-describedby': descId } : {})}
      />
    </div>
  );
}
