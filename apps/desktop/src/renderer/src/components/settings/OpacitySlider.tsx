/** How solid a window is, 30 to 100%. */
export function OpacitySlider({
  id,
  label,
  value,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  /** 0.3 to 1. */
  value: number;
  disabled?: boolean;
  onChange(value: number): void;
}) {
  const solid = Math.round(value * 100);
  return (
    <div className="grid gap-2 py-3 short:py-2">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <span className="text-sm text-muted tabular-nums">{solid}% solid</span>
      </div>
      <input
        id={id}
        type="range"
        min={30}
        max={100}
        step={5}
        value={solid}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        className="w-full accent-accent"
      />
    </div>
  );
}
