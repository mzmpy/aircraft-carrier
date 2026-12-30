import type { AppState } from '../shared/contracts';

export const PREFERENCES_STORAGE_KEY = 'j36-flight-lab:prefs:v1';
export const PREFERENCES_SCHEMA_VERSION = 1;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

function browserStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Privacy modes can throw merely on access.
  }
  return undefined;
}

/** Read the five deliberately persisted preferences; corrupt/wrong-version data is ignored. */
export function loadPreferences(storage?: ReadStorage): Partial<AppState> {
  const store = storage ?? browserStorage();
  if (!store) return {};
  try {
    const raw = store.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const data = parsed as Record<string, unknown>;
    if (data.v !== PREFERENCES_SCHEMA_VERSION) return {};
    const out: Partial<AppState> = {};
    if (data.quality === 'high' || data.quality === 'medium' || data.quality === 'low') out.quality = data.quality;
    if (typeof data.adaptiveQuality === 'boolean') out.adaptiveQuality = data.adaptiveQuality;
    if (data.timeScale === 0.25 || data.timeScale === 0.5 || data.timeScale === 1 || data.timeScale === 2) {
      out.timeScale = data.timeScale;
    }
    if (data.motionPreference === 'system' || data.motionPreference === 'reduce' || data.motionPreference === 'full') {
      out.motionPreference = data.motionPreference;
    }
    if (typeof data.hudVisible === 'boolean') out.hudVisible = data.hudVisible;
    return out;
  } catch {
    return {};
  }
}

/** Persist only the explicit NFR-009 preference subset; storage failures are swallowed. */
export function savePreferences(state: AppState, storage?: WriteStorage): void {
  const store = storage ?? browserStorage();
  if (!store) return;
  try {
    store.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({
      v: PREFERENCES_SCHEMA_VERSION,
      quality: state.quality,
      adaptiveQuality: state.adaptiveQuality,
      timeScale: state.timeScale,
      motionPreference: state.motionPreference,
      hudVisible: state.hudVisible,
    }));
  } catch {
    // Quota and privacy failures must never affect flight or UI state.
  }
}
