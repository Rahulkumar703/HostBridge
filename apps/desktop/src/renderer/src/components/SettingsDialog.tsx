import { useEffect, useState, type ReactNode } from 'react';
import type { AppInfo } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import type { CallState } from '../realtime/types';
import { OwnerPanel } from './OwnerPanel';

export type SettingsTab = 'audio' | 'video' | 'profile' | 'room' | 'about';

interface SettingsDialogProps {
  state: CallState;
  inCall: boolean;
  user: { displayName: string; email: string } | null;
  info: AppInfo | null;
  /** Present only for the owner of the room being joined; shows the Room controls page. */
  owner: {
    code: string;
    selfIdentity: string;
    rooms: RoomsApi;
    getAccessToken(): Promise<string | null>;
    onEnded(): void;
  } | null;
  initialTab?: SettingsTab;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onSignOut(): void;
  onClose(): void;
}

function Switch({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange(): void;
}) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-field border border-line bg-bg p-4 shadow-inset">
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={onChange}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition ${on ? 'border-transparent bg-accent' : 'border-line bg-surface-2'}`}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 h-5.5 w-5.5 rounded-full transition-all ${on ? 'left-6 bg-accent-ink' : 'left-0.5 bg-muted'}`}
        />
      </button>
    </div>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3 last:border-0">
      <dt className="text-muted">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** One place for everything that is not the call itself, so the call screen stays quiet. */
export function SettingsDialog({
  state,
  inCall,
  user,
  info,
  owner,
  initialTab = 'audio',
  onToggleMicrophone,
  onToggleCamera,
  onSignOut,
  onClose,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'audio', label: 'Audio' },
    { id: 'video', label: 'Video' },
    ...(user ? [{ id: 'profile' as const, label: 'Profile' }] : []),
    ...(owner ? [{ id: 'room' as const, label: 'Room controls' }] : []),
    { id: 'about', label: 'About' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-20 grid place-items-center bg-black/70 p-6 backdrop-blur-sm"
    >
      <div className="card grid h-[34rem] max-h-full w-full max-w-4xl animate-rise grid-cols-[13rem_1fr] overflow-hidden">
        <nav
          aria-label="Settings sections"
          className="grid content-start gap-1 border-r border-line p-4"
        >
          <p className="eyebrow px-3 pt-2 pb-4">Settings</p>
          <div role="tablist" aria-orientation="vertical" className="grid gap-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`settings-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls="settings-panel"
                onClick={() => setTab(item.id)}
                className={`rounded-field px-3 py-2.5 text-left transition ${tab === item.id ? 'bg-surface-2 font-semibold text-accent shadow-raised' : 'text-muted hover:text-fg'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <div
          role="tabpanel"
          id="settings-panel"
          aria-labelledby={`settings-tab-${tab}`}
          className="grid content-start gap-5 overflow-auto p-8"
        >
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-2xl font-semibold tracking-tight">
              {tabs.find((item) => item.id === tab)?.label}
            </h2>
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Close
            </button>
          </div>

          {tab === 'audio' && (
            <>
              <Switch
                label="Microphone"
                hint={
                  inCall ? 'Send your voice to the room.' : 'Join a call to use your microphone.'
                }
                on={state.micEnabled}
                onChange={onToggleMicrophone}
              />
              <p className="text-sm text-muted">
                Windows decides which microphone and speaker are used. Change them in Windows sound
                settings.
              </p>
            </>
          )}

          {tab === 'video' && (
            <>
              <Switch
                label="Camera"
                hint={inCall ? 'Send your video to the room.' : 'Join a call to use your camera.'}
                on={state.cameraEnabled}
                onChange={onToggleCamera}
              />
              <p className="text-sm text-muted">
                Your own video is shown mirrored to you. Others see it the normal way round.
              </p>
            </>
          )}

          {tab === 'profile' && user && (
            <>
              <dl>
                <Row term="Name">{user.displayName}</Row>
                <Row term="Email">{user.email}</Row>
              </dl>
              <div>
                <button type="button" onClick={onSignOut} className="btn btn-secondary">
                  Sign out
                </button>
              </div>
            </>
          )}

          {tab === 'room' && owner && (
            <OwnerPanel
              code={owner.code}
              selfIdentity={owner.selfIdentity}
              rooms={owner.rooms}
              getAccessToken={owner.getAccessToken}
              onEnded={() => {
                owner.onEnded();
                onClose();
              }}
            />
          )}

          {tab === 'about' && (
            <dl>
              <Row term="Version">{info?.version ?? '…'}</Row>
              <Row term="Platform">{info?.platform ?? '…'}</Row>
              <Row term="Hidden from screen capture">
                {info ? (info.contentProtection ? 'On' : 'Off') : '…'}
              </Row>
              <Row term="Show or hide the window">Ctrl + \</Row>
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}
