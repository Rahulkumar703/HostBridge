import { useId, useSyncExternalStore, type ReactNode } from 'react';
import {
  CAMERA_QUALITIES,
  CAMERA_QUALITY_LABEL,
  VIEWER_QUALITIES,
  VIEWER_QUALITY_LABEL,
} from '@hostbridge/shared';
import type { CallQuality } from '../realtime/callQuality';
import { SCREEN_CHOICES, SCREEN_CHOICE_LABEL } from '../realtime/videoQuality';
import { Dialog } from './ui/Dialog';

/** One choice group: a radio group of round buttons, the chosen one filled (never color alone). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange(value: T): void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${on ? 'gold-glass font-semibold text-accent-ink' : 'ctl-glass !h-auto !w-auto text-muted hover:text-fg'}`}
          >
            {labels[option]}
          </button>
        );
      })}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="-mb-2 border-t border-line pt-3 text-xs font-medium uppercase tracking-wide text-muted">
      {children}
    </p>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <h3 id={id} className="font-medium">
        {title}
      </h3>
      {children}
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </section>
  );
}

/** The Quality sheet of the call bar: what I send (camera, screen) and what I receive. */
export function QualityDialog({
  quality,
  sharing,
  cameraOn,
  onClose,
}: {
  quality: CallQuality;
  sharing: boolean;
  cameraOn: boolean;
  onClose(): void;
}) {
  const snap = useSyncExternalStore(quality.subscribe, quality.getSnapshot);
  return (
    <Dialog title="Video quality: sending and viewing" size="sm" backdropClose onClose={onClose}>
      <div className="grid gap-5">
        <p className="text-sm text-muted">
          <strong className="font-medium text-fg">Sending</strong> is how sharp others see you and
          your screen. <strong className="font-medium text-fg">Viewing</strong> is how sharp you see
          everyone else.
        </p>
        <SectionLabel>Sending (what others see)</SectionLabel>
        <Group
          title="Your camera"
          hint={
            cameraOn
              ? 'Your camera restarts for a moment when you change this.'
              : 'Used when your camera is on.'
          }
        >
          <Segmented
            label="Your camera quality"
            value={snap.camera}
            options={CAMERA_QUALITIES}
            labels={CAMERA_QUALITY_LABEL}
            onChange={(value) => void quality.setCamera(value)}
          />
        </Group>
        <Group
          title="Your screen share"
          hint={
            snap.screenNext
              ? 'This share keeps its old quality. The new one applies the next time you share.'
              : sharing
                ? 'Applied to your running share when possible.'
                : 'Higher choices use more CPU and bandwidth.'
          }
        >
          <Segmented
            label="Your screen share quality"
            value={snap.screen}
            options={SCREEN_CHOICES}
            labels={SCREEN_CHOICE_LABEL}
            onChange={(value) => void quality.setScreen(value)}
          />
        </Group>
        <SectionLabel>Viewing (what you see)</SectionLabel>
        <Group
          title="View quality of other people's video"
          hint="Applies to everyone's cameras and shared screens that you watch. Auto follows the tile size and your network. Lower saves bandwidth and CPU. To pick it for one video only, hover that video and use its quality button."
        >
          <Segmented
            label="Quality you receive"
            value={snap.viewer}
            options={VIEWER_QUALITIES}
            labels={VIEWER_QUALITY_LABEL}
            onChange={quality.setViewer}
          />
        </Group>
      </div>
    </Dialog>
  );
}
