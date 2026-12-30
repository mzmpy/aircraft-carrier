import { describe, expect, it, vi } from 'vitest';
import { createInitialAppState } from '../../src/app/store';
import { loadPreferences, savePreferences, PREFERENCES_STORAGE_KEY } from '../../src/app/preferences';

describe('preferences persistence (NFR-009)', () => {
  it('round-trips only the five persisted preferences with schema v1', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (key: string) => mem.get(key) ?? null, setItem: (key: string, value: string) => { mem.set(key, value); } };
    const state = createInitialAppState({ quality: 'medium', adaptiveQuality: false, timeScale: 0.5, motionPreference: 'reduce', hudVisible: false });
    savePreferences(state, storage);
    const raw = mem.get(PREFERENCES_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!);
    expect(parsed).toEqual({ v: 1, quality: 'medium', adaptiveQuality: false, timeScale: 0.5, motionPreference: 'reduce', hudVisible: false });
    expect(Object.keys(parsed)).toHaveLength(6);
    expect(loadPreferences(storage)).toEqual({ quality: 'medium', adaptiveQuality: false, timeScale: 0.5, motionPreference: 'reduce', hudVisible: false });
  });

  it('ignores missing, invalid, wrong-version, and out-of-domain payloads', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (key: string) => mem.get(key) ?? null, setItem: (key: string, value: string) => { mem.set(key, value); } };
    expect(loadPreferences(storage)).toEqual({});
    mem.set(PREFERENCES_STORAGE_KEY, '{broken');
    expect(loadPreferences(storage)).toEqual({});
    mem.set(PREFERENCES_STORAGE_KEY, JSON.stringify({ v: 2, quality: 'low' }));
    expect(loadPreferences(storage)).toEqual({});
    mem.set(PREFERENCES_STORAGE_KEY, JSON.stringify({ v: 1, quality: 'ultra', adaptiveQuality: 'yes', timeScale: 3, motionPreference: 'turbo', hudVisible: 1, extra: true }));
    expect(loadPreferences(storage)).toEqual({});
    mem.set(PREFERENCES_STORAGE_KEY, JSON.stringify({ v: 1, quality: 'low', adaptiveQuality: true, timeScale: 2, motionPreference: 'full', hudVisible: true }));
    expect(loadPreferences(storage)).toEqual({ quality: 'low', adaptiveQuality: true, timeScale: 2, motionPreference: 'full', hudVisible: true });
  });

  it('swallows storage exceptions and missing storage without throwing', () => {
    const brokenRead = { getItem: vi.fn(() => { throw new Error('denied'); }) };
    const brokenWrite = { setItem: vi.fn(() => { throw new Error('quota'); }) };
    expect(loadPreferences(brokenRead)).toEqual({});
    expect(() => savePreferences(createInitialAppState(), brokenWrite)).not.toThrow();
    expect(() => savePreferences(createInitialAppState(), undefined)).not.toThrow();
    expect(loadPreferences(undefined)).toEqual({});
  });
});
