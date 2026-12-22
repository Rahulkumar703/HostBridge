import { useCallback, useEffect, useState } from 'react';
import type {
  AnswerMode,
  AnswerWait,
  AnswerProviderId,
  AnswerSettings,
  AnswersApi,
} from '@hostbridge/shared';
import { ANSWER_SETTINGS_CHANGED } from '../hooks/useAnswers';
import { AI_PROVIDERS, AI_PROVIDER_LIST } from './aiProviders';
import { AnswerKeySettings } from './AnswerKeySettings';
import { AiSettingsSkeleton } from './skeletons/SettingsSkeletons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { Toggle } from './ui/Toggle';

export type AiSettingsApi = Pick<AnswersApi, 'getSettings' | 'setSettings'> &
  Pick<
    AnswersApi,
    'getKeys' | 'addKey' | 'removeKey' | 'enableKey' | 'renameKey' | 'moveKey' | 'recheckKeys'
  >;

const MODES = [
  { id: 'questions', label: 'Questions only' },
  { id: 'every', label: 'Every line' },
] as const;

const WAITS = [
  { id: 'short', label: 'Short' },
  { id: 'normal', label: 'Normal' },
  { id: 'long', label: 'Long' },
] as const;

/** Settings > AI: the default AI, the answer switches and the saved keys (RA-01). */
export function AiSettings({ api }: { api: AiSettingsApi }) {
  const [settings, setSettings] = useState<AnswerSettings | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .getSettings()
      .then((s) => current && setSettings(s))
      .catch(() => current && setError('Could not read the AI settings. Try again.'));
    return () => {
      current = false;
    };
  }, [api]);

  const apply = useCallback(
    async (next: AnswerSettings, confirmed: boolean) => {
      setError(null);
      try {
        await api.setSettings(next, confirmed);
        setSettings(next);
        // A call in progress re-reads the settings (no polling).
        window.dispatchEvent(new Event(ANSWER_SETTINGS_CHANGED));
      } catch {
        setError('Could not save the setting. Try again.');
      }
    },
    [api],
  );

  if (!settings) {
    return error ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {error}
      </p>
    ) : (
      <AiSettingsSkeleton label="Loading AI settings" />
    );
  }

  const first = settings.providerOrder[0];
  const rest = settings.providerOrder.slice(1);
  const choose = (id: AnswerProviderId) => {
    if (id === first) return;
    const providerOrder = [id, ...settings.providerOrder.filter((p) => p !== id)];
    void apply({ ...settings, providerOrder }, settings.enabled);
  };

  return (
    <section aria-label="AI" className="grid gap-4">
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
      )}

      <div className="grid gap-2">
        <h3 className="label" id="default-ai-label">
          Default AI
        </h3>
        <div
          role="radiogroup"
          aria-labelledby="default-ai-label"
          className="grid grid-cols-2 gap-2"
        >
          {AI_PROVIDER_LIST.map((id) => {
            const chosen = id === first;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => choose(id)}
                className={`flex min-w-0 items-center gap-2 rounded-card px-3 py-2.5 text-left [&_svg]:size-6 [&_svg]:shrink-0 ${
                  chosen ? 'gold-glass text-accent-ink' : 'row-glass text-muted hover:text-fg'
                }`}
              >
                {AI_PROVIDERS[id].icon}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">
                    {AI_PROVIDERS[id].name}
                  </span>
                  <span className="block truncate text-xs">{chosen ? 'Default' : 'Fallback'}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted">
          {first && AI_PROVIDERS[first].name} answers first.
          {rest.length > 0 &&
            ` If it cannot, ${rest.map((id) => AI_PROVIDERS[id].name).join(', then ')} is tried automatically.`}
        </p>
      </div>

      <div className="glass rounded-field px-4">
        <Toggle
          label="Answer automatically"
          description="Answers questions as they are asked. Sends question text, not audio, to the provider you choose."
          checked={settings.enabled}
          onChange={(on) =>
            on
              ? setAsking(true)
              : void apply({ ...settings, enabled: false, autoAnswer: false }, false)
          }
        />
      </div>

      {settings.enabled && (
        <div className="grid gap-2">
          <span className="label">Answer when</span>
          <SegmentedTabs
            label="Answer mode"
            tabs={MODES}
            value={settings.mode}
            onChange={(mode: AnswerMode) => void apply({ ...settings, mode }, settings.enabled)}
          />
        </div>
      )}

      {settings.enabled && (
        <div className="grid gap-2">
          <span className="label">Wait after I stop talking</span>
          <SegmentedTabs
            label="Wait before answering"
            tabs={WAITS}
            value={settings.waitAfterSpeech}
            onChange={(waitAfterSpeech: AnswerWait) =>
              void apply({ ...settings, waitAfterSpeech }, settings.enabled)
            }
          />
          <p className="text-xs text-muted">
            A longer wait keeps a question you pause in the middle of in one piece, and uses fewer
            answer requests.
          </p>
        </div>
      )}

      <div className="glass rounded-field px-4">
        <Toggle
          label="Include shared-screen sound"
          description="Speech from a shared screen counts as a question source."
          checked={settings.includeShareAudio}
          onChange={(includeShareAudio) =>
            void apply({ ...settings, includeShareAudio }, settings.enabled)
          }
        />
      </div>

      <AnswerKeySettings
        api={api}
        rotate={settings.rotateKeys}
        onRotate={(p, on) =>
          void apply(
            { ...settings, rotateKeys: { ...settings.rotateKeys, [p]: on } },
            settings.enabled,
          )
        }
      />

      {asking && (
        <ConfirmDialog
          title="Turn on answers?"
          confirmLabel="Turn on"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void apply({ ...settings, enabled: true, autoAnswer: true }, true);
          }}
        >
          <div className="grid gap-3">
            <p>
              Transcript text and your four fields (Introduction, Resume, Projects, Instructions) go
              to the provider you choose. Audio is never sent.
            </p>
            <p>Gemini&apos;s free tier may use this data to improve Google products.</p>
            <p>Other people in the room are told that answers are on.</p>
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}
