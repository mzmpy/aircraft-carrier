import { describe, expect, it } from 'vitest';
import {
  ADAPTIVE_COOLDOWN_MS, ADAPTIVE_P75_THRESHOLD_MS, ADAPTIVE_WINDOW_MS, createAdaptiveQualityController,
} from '../../src/app/qualityController';

describe('adaptive quality controller (requirements §12.2)', () => {
  it('keeps contract constants: 3.0 s window, p75 > 24 ms and >= 8 s cooldown', () => {
    expect(ADAPTIVE_WINDOW_MS).toBe(3000);
    expect(ADAPTIVE_P75_THRESHOLD_MS).toBe(24);
    expect(ADAPTIVE_COOLDOWN_MS).toBeGreaterThanOrEqual(8000);
  });

  it('does not downgrade for 0.8–1.0 s at 26 ms (window not full)', () => {
    const q = createAdaptiveQualityController('high');
    let elapsed = 0;
    let sawSuggestion = false;
    for (let i = 0; i < 38; i += 1) { elapsed += 26; if (q.sample(26) !== null) sawSuggestion = true; }
    expect(elapsed).toBeGreaterThanOrEqual(800);
    expect(elapsed).toBeLessThan(3000);
    expect(sawSuggestion).toBe(false);
    expect(q.getSnapshot().tier).toBe('high');
    expect(q.getSnapshot().windowDurationMs).toBeLessThan(3000);
  });

  it('downgrades only after a full 3.0 s slow window and enforces at least 8 s between automatic steps', () => {
    const q = createAdaptiveQualityController('high');
    const events: Array<{ tier: string; atMs: number }> = [];
    let elapsed = 0;
    for (let i = 0; i < 700; i += 1) {
      elapsed += 26;
      const suggested = q.sample(26);
      if (suggested !== null) events.push({ tier: suggested, atMs: elapsed });
    }
    expect(events.map((event) => event.tier)).toEqual(['medium', 'low']);
    expect(events[0].atMs).toBeGreaterThanOrEqual(3000);
    expect(events[1].atMs - events[0].atMs).toBeGreaterThanOrEqual(8000);
    expect(q.getSnapshot().tier).toBe('low');
    // Once low, no further automatic change/upgrade is possible.
    expect(q.injectFrameDurations(Array(500).fill(0.05))).toBeNull();
  });

  it('uses p75, not p95: a ~17% stream of 60 ms outliers with a fast majority never triggers', () => {
    const q = createAdaptiveQualityController('high');
    const durations: number[] = [];
    for (let cycle = 0; cycle < 50; cycle += 1) durations.push(0.016, 0.016, 0.016, 0.016, 0.016, 0.06);
    expect(q.injectFrameDurations(durations)).toBeNull();
    const snap = q.getSnapshot();
    expect(snap.tier).toBe('high');
    expect(snap.p75FrameMs).toBeLessThanOrEqual(24);
    expect(snap.p95FrameMs).toBeGreaterThan(24);
    expect(snap.windowDurationMs).toBeGreaterThanOrEqual(3000);
  });

  it('ignores invalid durations, reports sliding window statistics, and resets/setTier deterministically', () => {
    const q = createAdaptiveQualityController('high', { windowMs: 1000, p75ThresholdMs: 24, cooldownMs: 1000 });
    q.injectFrameDurations([0.01, 0.02, 0.03, Number.NaN, -1, 0]);
    const snap = q.getSnapshot();
    expect(snap.sampleCount).toBe(3);
    expect(snap.medianFrameMs).toBeCloseTo(20, 10);
    expect(snap.p75FrameMs).toBeCloseTo(30, 10);
    expect(snap.p95FrameMs).toBeCloseTo(30, 10);
    // Adding more fast frames must slide the old 30 ms window out (time-based, not a fixed sample count).
    q.injectFrameDurations(Array(100).fill(0.012));
    expect(q.getSnapshot().windowDurationMs).toBeLessThanOrEqual(1000 + 12.001);
    expect(q.getSnapshot().sampleCount).toBeLessThan(100);
    q.reset();
    expect(q.getSnapshot()).toMatchObject({ tier: 'high', sampleCount: 0, windowDurationMs: 0, p75FrameMs: 0, cooldownRemainingMs: 0 });
    q.setTier('low');
    expect(q.getSnapshot().tier).toBe('low');
    q.setTier('high');
    expect(q.getSnapshot().tier).toBe('high');
    expect(q.getSnapshot().sampleCount).toBe(0);
  });

  it('honours configurable thresholds and cooldown via the same time model (unit fast path)', () => {
    const q = createAdaptiveQualityController('high', { windowMs: 1000, p75ThresholdMs: 24, cooldownMs: 8000 });
    expect(q.injectFrameDurations(Array(50).fill(0.026))).toBe('medium');
    expect(q.injectFrameDurations(Array(200).fill(0.026))).toBeNull(); // still inside 8 s of sampled time
    expect(q.getSnapshot().cooldownRemainingMs).toBeGreaterThan(0);
    expect(q.injectFrameDurations(Array(300).fill(0.026))).toBe('low');
  });
});
