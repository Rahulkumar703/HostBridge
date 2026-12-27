import type { ComponentProps } from 'react';
import { CaptionsIcon, PaperclipIcon } from './ComposerIcons';
import { ComposerPopup } from './ComposerPopup';
import { EmojiGrid } from './EmojiPicker';
import { SmileIcon } from './Icons';
import { SavedSubtitlesPicker } from './SavedSubtitlesPicker';

/** The clip beside a message box, in a call and in Messages: emoji, and saved captions to send. */
export function AttachPopup({
  onEmoji,
  captions,
  disabled = false,
}: {
  onEmoji(emoji: string): void;
  captions: ComponentProps<typeof SavedSubtitlesPicker>;
  disabled?: boolean;
}) {
  return (
    <ComposerPopup
      triggerLabel="Attach"
      triggerIcon={<PaperclipIcon />}
      disabled={disabled}
      tabs={[
        {
          id: 'emoji',
          label: 'Emoji',
          icon: <SmileIcon />,
          content: () => <EmojiGrid onPick={onEmoji} />,
        },
        {
          id: 'subtitles',
          label: 'Captions',
          icon: <CaptionsIcon />,
          content: () => <SavedSubtitlesPicker {...captions} />,
        },
      ]}
    />
  );
}
