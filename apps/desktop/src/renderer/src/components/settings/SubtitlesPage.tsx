import type { FloatsController } from '../../hooks/useFloats';
import { SubtitleEngineSettings } from '../SubtitleEngineSettings';
import { SubtitleModelSettings } from '../SubtitleModelSettings';
import { SubtitleHistorySettings, CaptionSources } from '../SubtitlePrefToggles';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

/** Settings > Captions: everything about captions. What does not apply now is not shown. */
export function SubtitlesPage({
  subtitlesRunning,
  floats,
}: {
  subtitlesRunning: boolean;
  floats: Pick<FloatsController, 'prefs' | 'set'>;
}) {
  const { subtitles, history } = window.hostbridge;
  return (
    <>
      <SettingsGroup title="Show captions for">
        <CaptionSources api={history} />
      </SettingsGroup>
      <SubtitleEngineSettings
        api={subtitles}
        subtitlesRunning={subtitlesRunning}
        localPanel={<SubtitleModelSettings api={subtitles} subtitlesRunning={subtitlesRunning} />}
      />
      {/* They go there with the button on the captions; the way back is here too, as they hide when
          nobody speaks. */}
      {floats.prefs.captions && (
        <SettingsGroup title="Captions window">
          <SettingsRow label="Captions are in their own window">
            <button
              type="button"
              onClick={() => floats.set({ captions: false })}
              className="btn-secondary-glass btn-sm"
            >
              Put back
            </button>
          </SettingsRow>
        </SettingsGroup>
      )}
      <SettingsGroup title="Copy and save">
        <SubtitleHistorySettings api={history} />
      </SettingsGroup>
    </>
  );
}
