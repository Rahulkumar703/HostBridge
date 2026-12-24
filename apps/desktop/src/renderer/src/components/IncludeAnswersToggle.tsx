import { Toggle } from './ui/Toggle';

/**
 * The one "Include answers" switch for sending a saved meeting (Share in My rooms and the chat's
 * Attach > Subtitles). Off by default: only what was said is sent; on adds the AI answers.
 */
export function IncludeAnswersToggle({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange(checked: boolean): void;
  disabled?: boolean;
}) {
  return (
    <Toggle
      label="Include answers"
      description="Off: only what was said is sent. On: the AI answers are sent too."
      checked={checked}
      onChange={onChange}
      disabled={disabled}
    />
  );
}
