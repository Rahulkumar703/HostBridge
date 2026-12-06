/** A small round icon button. The label is the accessible name and the tooltip. */
export function IconButton({
  label,
  onClick,
  children,
  tone = 'plain',
  disabled = false,
  type = 'button',
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
  tone?: 'plain' | 'danger' | 'primary';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const tones = {
    plain: 'ctl-glass text-muted hover:text-fg',
    danger: 'ctl-glass text-danger',
    primary: 'ctl-glass-on',
  } as const;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`!h-8 !w-8 shrink-0 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-4 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

/** A compact text pill button (for confirmations). */
export function PillButton({
  onClick,
  children,
  tone = 'plain',
}: {
  onClick(): void;
  children: React.ReactNode;
  tone?: 'plain' | 'danger' | 'primary';
}) {
  const tones = {
    plain: 'btn-secondary-glass',
    danger: 'btn-secondary-glass text-danger',
    primary: 'btn-primary',
  } as const;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`btn !px-3 !py-1.5 !text-sm !font-medium focus-visible:outline-2 focus-visible:outline-accent ${tones[tone]}`}
    >
      {children}
    </button>
  );
}
