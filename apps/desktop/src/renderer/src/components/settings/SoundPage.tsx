import { useEffect, useState } from 'react';
import { CAMERA_QUALITIES, CAMERA_QUALITY_LABEL, parseCameraQuality } from '@hostbridge/shared';
import {
  SCREEN_CHOICES,
  SCREEN_CHOICE_LABEL,
  parseScreenChoice,
} from '../../realtime/videoQuality';
import { setVideoQualityPrefs, useVideoQualityPrefs } from '../../realtime/videoQualityPrefs';
import type { DeviceKind, DeviceLists, SelectedDevices } from '../../realtime/types';
import { Dropdown, type DropdownOption } from '../Dropdown';
import { SettingsGroup } from './SettingsGroup';

export interface DevicesApi {
  list(): Promise<DeviceLists>;
  set(kind: DeviceKind, deviceId: string): void;
}

/** Every device list starts with the system default. */
function withDefault(devices: DropdownOption[] = []): DropdownOption[] {
  return [{ id: 'default', label: 'System default' }, ...devices];
}

/** Which microphone, speaker and camera to use (Settings and the call options). */
export function DeviceRows({
  devices,
  selected,
}: {
  devices: DevicesApi;
  selected: SelectedDevices;
}) {
  const [lists, setLists] = useState<DeviceLists | null>(null);
  useEffect(() => {
    let current = true;
    devices
      .list()
      .then((result) => current && setLists(result))
      .catch(() => undefined); // only the system default is offered
    return () => {
      current = false;
    };
  }, [devices]);
  return (
    <>
      <Dropdown
        inline
        label="Microphone"
        value={selected.audioInput ?? 'default'}
        options={withDefault(lists?.audioInputs)}
        onChange={(id) => devices.set('audioinput', id)}
      />
      <Dropdown
        inline
        label="Speaker"
        value={selected.audioOutput ?? 'default'}
        options={withDefault(lists?.audioOutputs)}
        onChange={(id) => devices.set('audiooutput', id)}
      />
      <Dropdown
        inline
        label="Camera"
        value={selected.videoInput ?? 'default'}
        options={withDefault(lists?.videoInputs)}
        onChange={(id) => devices.set('videoinput', id)}
      />
    </>
  );
}

/** Settings > Sound & video. */
export function SoundPage({
  devices,
  selected,
}: {
  devices: DevicesApi;
  selected: SelectedDevices;
}) {
  const prefs = useVideoQualityPrefs();
  return (
    <>
      <SettingsGroup title="Devices">
        <DeviceRows devices={devices} selected={selected} />
      </SettingsGroup>
      <SettingsGroup
        title="Quality when a call starts"
        note="Higher quality uses more CPU and internet. In a call, change it with the options button in the call bar."
      >
        <Dropdown
          inline
          label="My camera"
          value={prefs.camera}
          options={CAMERA_QUALITIES.map((id) => ({ id, label: CAMERA_QUALITY_LABEL[id] }))}
          onChange={(id) => setVideoQualityPrefs({ camera: parseCameraQuality(id) })}
        />
        <Dropdown
          inline
          label="My shared screen"
          value={prefs.screen}
          options={SCREEN_CHOICES.map((id) => ({ id, label: SCREEN_CHOICE_LABEL[id] }))}
          onChange={(id) => setVideoQualityPrefs({ screen: parseScreenChoice(id) })}
        />
      </SettingsGroup>
    </>
  );
}
