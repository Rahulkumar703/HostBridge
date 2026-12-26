import { SubtitleEngineSettings } from '../SubtitleEngineSettings';
import { SubtitleModelSettings } from '../SubtitleModelSettings';
import { SubtitleHistorySettings, SubtitleSourceToggles } from '../SubtitlePrefToggles';
import { SettingsGroup } from './SettingsGroup';

/** Settings > Subtitles: whose voice, what turns it into text, and what is kept. */
export function SubtitlesPage({ subtitlesRunning }: { subtitlesRunning: boolean }) {
  const { subtitles, history } = window.hostbridge;
  return (
    <>
      <SettingsGroup title="Show subtitles for">
        <SubtitleSourceToggles api={history} />
      </SettingsGroup>
      <SubtitleEngineSettings
        api={subtitles}
        subtitlesRunning={subtitlesRunning}
        localPanel={<SubtitleModelSettings api={subtitles} subtitlesRunning={subtitlesRunning} />}
      />
      <SettingsGroup title="Copy and save">
        <SubtitleHistorySettings api={history} />
      </SettingsGroup>
    </>
  );
}
