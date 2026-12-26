import { useSyncExternalStore } from 'react';
import {
  CAMERA_QUALITIES,
  CAMERA_QUALITY_LABEL,
  VIEWER_QUALITIES,
  VIEWER_QUALITY_LABEL,
} from '@hostbridge/shared';
import type { CallQuality } from '../realtime/callQuality';
import type { SelectedDevices } from '../realtime/types';
import { SCREEN_CHOICES, SCREEN_CHOICE_LABEL } from '../realtime/videoQuality';
import { GearIcon } from './Icons';
import { SettingsGroup } from './settings/SettingsGroup';
import { DeviceRows, type DevicesApi } from './settings/SoundPage';
import { SubtitleSourceToggles } from './SubtitlePrefToggles';
import { Dialog } from './ui/Dialog';

/** One choice group: a radio group of round buttons, the chosen one filled (never color alone). */
function Segmented<T extends string>({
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

function QualityRows({
  quality,
  sharing,
  cameraOn,
}: {
  quality: CallQuality;
  sharing: boolean;
  cameraOn: boolean;
}) {
  const snap = useSyncExternalStore(quality.subscribe, quality.getSnapshot);
  const row = 'grid gap-2 py-3 short:py-2';
  return (
    <SettingsGroup title="Video quality" note="Lower uses less internet and CPU.">
      <div className={row}>
        <div>
          <p className="font-medium">My camera</p>
          {cameraOn && (
            <p className="text-sm text-muted">
              The camera restarts for a moment when you change it.
            </p>
          )}
        </div>
        <Segmented
          label="Your camera quality"
          value={snap.camera}
          options={CAMERA_QUALITIES}
          labels={CAMERA_QUALITY_LABEL}
          onChange={(value) => void quality.setCamera(value)}
        />
      </div>
      <div className={row}>
        <div>
          <p className="font-medium">My shared screen</p>
          {snap.screenNext ? (
            <p className="text-sm text-muted">Applies the next time you share.</p>
          ) : (
            sharing && <p className="text-sm text-muted">Applied to your running share.</p>
          )}
        </div>
        <Segmented
          label="Your screen share quality"
          value={snap.screen}
          options={SCREEN_CHOICES}
          labels={SCREEN_CHOICE_LABEL}
          onChange={(value) => void quality.setScreen(value)}
        />
      </div>
      <div className={row}>
        <div>
          <p className="font-medium">What I see of others</p>
          <p className="text-sm text-muted">Auto follows the tile size and your internet.</p>
        </div>
        <Segmented
          label="Quality you receive"
          value={snap.viewer}
          options={VIEWER_QUALITIES}
          labels={VIEWER_QUALITY_LABEL}
          onChange={quality.setViewer}
        />
      </div>
    </SettingsGroup>
  );
}

/** The options button of the call bar: what people change most during a call, in one place. */
export function CallOptions({
  devices,
  selected,
  quality,
  sharing,
  cameraOn,
  onOpenSettings,
  onClose,
}: {
  devices: DevicesApi;
  selected: SelectedDevices;
  quality?: CallQuality;
  sharing: boolean;
  cameraOn: boolean;
  /** Opens the full Settings instead. */
  onOpenSettings(): void;
  onClose(): void;
}) {
  const history = window.hostbridge?.history;
  return (
    <Dialog
      title="Call options"
      size="md"
      backdropClose
      onClose={onClose}
      footer={
        <button type="button" onClick={onOpenSettings} className="btn-secondary-glass btn-sm">
          <GearIcon />
          All settings
        </button>
      }
    >
      <div className="grid gap-5 short:gap-3">
        <SettingsGroup title="Devices">
          <DeviceRows devices={devices} selected={selected} />
        </SettingsGroup>
        {history && (
          <SettingsGroup title="Show subtitles for">
            <SubtitleSourceToggles api={history} />
          </SettingsGroup>
        )}
        {quality && <QualityRows quality={quality} sharing={sharing} cameraOn={cameraOn} />}
      </div>
    </Dialog>
  );
}
