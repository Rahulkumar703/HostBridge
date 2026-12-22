import {
  answerContextSchema,
  answerContextUpdateSchema,
  answerSettingsSchema,
  answerKeyAddSchema,
  answerKeyEnableSchema,
  answerKeyMoveSchema,
  answerKeyRefSchema,
  answerKeyRenameSchema,
  answerProviderIdSchema,
  answerSetSettingsSchema,
  answerThisSchema,
  ANSWER_WAIT_MS,
  DEFAULT_ANSWER_SETTINGS,
  EMPTY_ANSWER_CONTEXT,
  type AnswerContext,
  type AnswerContextLengths,
  type AnswerEvent,
  type AnswerKeyView,
  type AnswerProviderId,
  type AnswerSettings,
  type AnswersApi,
} from '@hostbridge/shared';
import type { AnswerSink } from '../subtitles/service';
import type { EncryptedStore } from './answers-store';
import type { AnswerKeyManager } from './keys';
import type { AnswerService, AnswerServiceDeps } from './service';
import type { QuestionTracker, QuestionTrackerOptions, Schedule } from './trigger';
import type { FetchLike } from './providers/types';

/** Most recent subtitle lines kept (text only) so "Answer this" can find them. */
export const MAX_RECENT_LINES = 200;

/** What the controller needs from the subtitle service. */
export interface SubtitleAnswerPort {
  setAnswering(sink: AnswerSink | null): void;
  setKeyRotation?(on: boolean): void;
}

export interface AnswersControllerDeps {
  fetch: FetchLike;
  keys: Record<AnswerProviderId, AnswerKeyManager>;
  settingsStore: EncryptedStore<AnswerSettings>;
  contextStore: EncryptedStore<AnswerContext>;
  subtitles: SubtitleAnswerPort;
  send(event: AnswerEvent): void;
  /** Never receives questions, answers, context or keys. */
  log(message: string, fields?: Record<string, string | number>): void;
  /** Test hooks for the answer service (providers, catalog, timings). */
  serviceOverrides?: Partial<AnswerServiceDeps>;
  schedule?: Schedule;
}

export interface AnswersController extends Omit<AnswersApi, 'onEvent'> {
  /** Loads the saved settings and context; starts answering again if it was left on. */
  init(): Promise<void>;
  /** Stops everything (app quit). */
  dispose(): void;
}

interface Modules {
  createAnswerService: (deps: AnswerServiceDeps) => AnswerService;
  createQuestionTracker: (options: QuestionTrackerOptions) => QuestionTracker;
  isQuestion: (text: string) => boolean;
}

/**
 * Implements the renderer-facing API on top of the answer core. The service and the question
 * tracker are loaded (dynamic import) and created only while answering is on, and dropped when it is
 * turned off or subtitles stop, so an off or idle app has no timers and no listeners (RA-14).
 */
function definedOnly(update: Partial<AnswerContext>): Partial<AnswerContext> {
  return Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined));
}

export function createAnswersController(deps: AnswersControllerDeps): AnswersController {
  let settings: AnswerSettings = DEFAULT_ANSWER_SETTINGS;
  let context: AnswerContext = EMPTY_ANSWER_CONTEXT;
  let loaded: Promise<void> | null = null;
  let modules: Modules | null = null;
  let service: AnswerService | null = null;
  let tracker: QuestionTracker | null = null;
  /** Bumped by every enable or disable, so a late import is ignored. */
  let generation = 0;
  let active = false;
  const lines = new Map<string, string>(); // line id -> text, oldest first

  const ready = (): Promise<void> => {
    loaded ??= (async () => {
      const [s, c] = await Promise.all([deps.settingsStore.load(), deps.contextStore.load()]);
      settings = s;
      context = c;
    })();
    return loaded;
  };

  function drop(): void {
    tracker?.reset();
    service?.dispose();
    tracker = null;
    service = null;
    lines.clear();
  }

  /** Builds the service and tracker from the loaded modules. */
  function build(mods: Modules): void {
    service = mods.createAnswerService({
      fetch: deps.fetch,
      keys: deps.keys,
      getContext: () => context,
      getProviderOrder: () => settings.providerOrder,
      send: deps.send,
      log: deps.log,
      ...deps.serviceOverrides,
    });
  }

  /** The question tracker runs only while "Answer automatically" (enabled) is on (lines are kept anyway). */
  function syncTracker(mods: Modules): void {
    if (!settings.enabled || !service) {
      tracker?.reset();
      tracker = null;
      return;
    }
    if (tracker) return;
    const current = service;
    tracker = mods.createQuestionTracker({
      accept: (text) => settings.mode === 'every' || mods.isQuestion(text),
      onCandidate: ({ text }) => void current.answer(text),
      settleMs: () => ANSWER_WAIT_MS[settings.waitAfterSpeech],
      ...(deps.schedule ? { schedule: deps.schedule } : {}),
    });
  }

  const sink: AnswerSink = {
    onLine({ sourceId, seq, text }) {
      if (!active || !modules) return;
      if (!settings.includeShareAudio && sourceId.startsWith('share:')) return;
      if (!service) build(modules);
      syncTracker(modules);
      lines.delete(`${sourceId}:${String(seq)}`);
      lines.set(`${sourceId}:${String(seq)}`, text);
      if (lines.size > MAX_RECENT_LINES) {
        const oldest = lines.keys().next().value;
        if (oldest !== undefined) lines.delete(oldest);
      }
      tracker?.push(sourceId, text);
    },
    onStop() {
      drop();
    },
  };

  async function activate(): Promise<void> {
    const mine = ++generation;
    modules ??= await (async (): Promise<Modules> => {
      const [svc, trig] = await Promise.all([import('./service'), import('./trigger')]);
      return {
        createAnswerService: svc.createAnswerService,
        createQuestionTracker: trig.createQuestionTracker,
        isQuestion: trig.isQuestion,
      };
    })();
    if (mine !== generation) return;
    const was = active;
    active = true;
    deps.subtitles.setAnswering(sink);
    if (!was) deps.send({ type: 'status', state: 'idle' });
  }

  function deactivate(): void {
    generation++;
    const was = active;
    active = false;
    deps.subtitles.setAnswering(null);
    drop();
    if (was) deps.send({ type: 'status', state: 'off' });
  }

  /** Pushes the saved round-robin switches to the key lists (in memory only). */
  function applyRotation(): void {
    for (const p of Object.keys(deps.keys) as AnswerProviderId[]) {
      deps.keys[p].setRotation(settings.rotateKeys[p]);
    }
    deps.subtitles.setKeyRotation?.(settings.rotateKeys.subtitles);
  }

  const manager = (provider: AnswerProviderId): AnswerKeyManager =>
    deps.keys[answerProviderIdSchema.parse(provider)];

  const lengths = (c: AnswerContext): AnswerContextLengths => ({
    introduction: c.introduction.length,
    resume: c.resume.length,
    project: c.project.length,
    instructions: c.instructions.length,
  });

  return {
    async init() {
      await ready();
      applyRotation();
      if (settings.enabled) await activate();
    },
    dispose() {
      deactivate();
    },
    async getSettings() {
      await ready();
      return settings;
    },
    async setSettings(next, confirmed) {
      const parsed = answerSetSettingsSchema.parse({ settings: next, confirmed });
      await ready();
      // Sending lines to an online service needs the user's explicit yes (RA-01).
      if (parsed.settings.enabled && !parsed.confirmed) {
        throw new Error('Answers need your confirmation');
      }
      await deps.settingsStore.save(parsed.settings);
      settings = answerSettingsSchema.parse(parsed.settings);
      applyRotation();
      if (modules) syncTracker(modules);
      if (settings.enabled) await activate();
      else deactivate();
    },
    async getContext() {
      await ready();
      // For the settings form only (ADR-0022). Never logged.
      return { ...context };
    },
    async getContextLengths() {
      await ready();
      return lengths(context);
    },
    async setContext(next) {
      const update = answerContextUpdateSchema.parse(next);
      await ready();
      // Omitted fields stay as saved; an empty string clears one.
      const parsed = answerContextSchema.parse({ ...context, ...definedOnly(update) });
      await deps.contextStore.save(parsed);
      context = parsed;
      deps.log('answers.context.saved', {
        introduction: parsed.introduction.length,
        resume: parsed.resume.length,
        project: parsed.project.length,
        instructions: parsed.instructions.length,
      });
    },
    async getKeys(provider): Promise<AnswerKeyView[]> {
      return manager(provider).views();
    },
    async addKey(input) {
      const { provider, label, key } = answerKeyAddSchema.parse(input);
      await manager(provider).add(label, key);
    },
    async removeKey(input) {
      const { provider, id } = answerKeyRefSchema.parse(input);
      await manager(provider).remove(id);
    },
    async enableKey(input) {
      const { provider, id, enabled } = answerKeyEnableSchema.parse(input);
      await manager(provider).setEnabled(id, enabled);
    },
    async renameKey(input) {
      const { provider, id, label } = answerKeyRenameSchema.parse(input);
      await manager(provider).rename(id, label);
    },
    async moveKey(input) {
      const { provider, id, direction } = answerKeyMoveSchema.parse(input);
      await manager(provider).move(id, direction);
    },
    async recheckKeys(provider) {
      await manager(provider).recheck();
    },
    async answerThis(lineId) {
      const { lineId: id } = answerThisSchema.parse({ lineId });
      const text = lines.get(id);
      if (!active || !service || text === undefined) {
        deps.log('answers.answerThis.unavailable', {
          active: active ? 1 : 0,
          service: service ? 1 : 0,
          known: text === undefined ? 0 : 1,
          lines: lines.size,
        });
        throw new Error('That line is not available');
      }
      void service.answer(text); // the answer streams as events; this call returns at once
    },
    async cancel() {
      service?.cancel();
    },
  };
}
