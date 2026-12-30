import type { QualityTier } from '../shared/contracts';

export const ADAPTIVE_WINDOW_MS = 3000;
export const ADAPTIVE_P75_THRESHOLD_MS = 24;
export const ADAPTIVE_COOLDOWN_MS = 8000;

export interface AdaptiveQualityOptions {
  windowMs?: number;
  p75ThresholdMs?: number;
  cooldownMs?: number;
}

export interface AdaptiveQualitySnapshot {
  tier: QualityTier;
  sampleCount: number;
  /** Sum of the frame durations still inside the sliding time window. */
  windowDurationMs: number;
  medianFrameMs: number;
  p75FrameMs: number;
  p95FrameMs: number;
  cooldownRemainingMs: number;
  /** Alias retained for older telemetry readers. */
  cooldownRemaining: number;
}

export interface AdaptiveQualityController {
  /** Feed one real render interval (ms). Hidden / autoLoop=false periods must not be fed. */
  sample(frameTimeMs: number): QualityTier | null;
  injectFrameDurations(durationsS: readonly number[]): QualityTier | null;
  reset(): void;
  setTier(tier: QualityTier): void;
  getSnapshot(): AdaptiveQualitySnapshot;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

/**
 * Requirements §12.2 adaptive quality:
 * - sliding time window of 3.0 s of sampled frame durations (callers exclude hidden / autoLoop=false);
 * - only once the window is full, a p75 frame time > 24 ms downgrades one tier;
 * - minimum 8 s of real sampled time between automatic downgrades;
 * - down-only, so there is no upward oscillation.
 */
export function createAdaptiveQualityController(initialTier: QualityTier = 'high', options: AdaptiveQualityOptions = {}): AdaptiveQualityController {
  const windowMs = Math.max(1, options.windowMs ?? ADAPTIVE_WINDOW_MS);
  const thresholdMs = options.p75ThresholdMs ?? ADAPTIVE_P75_THRESHOLD_MS;
  const cooldownMs = Math.max(0, options.cooldownMs ?? ADAPTIVE_COOLDOWN_MS);
  const initial = initialTier;
  let tier: QualityTier = initialTier;
  let elapsedMs = 0;
  let lastDowngradeAtMs: number | null = null;
  /** endMs is accumulated sampled frame time (the end of that frame). */
  const window: Array<{ endMs: number; ms: number }> = [];

  function cooldownRemaining(): number {
    if (lastDowngradeAtMs === null) return 0;
    return Math.max(0, cooldownMs - (elapsedMs - lastDowngradeAtMs));
  }

  function snapshot(): AdaptiveQualitySnapshot {
    const durations = window.map((entry) => entry.ms).sort((a, b) => a - b);
    const windowDurationMs = durations.reduce((sum, ms) => sum + ms, 0);
    const remaining = cooldownRemaining();
    return {
      tier,
      sampleCount: durations.length,
      windowDurationMs,
      medianFrameMs: percentile(durations, 0.5),
      p75FrameMs: percentile(durations, 0.75),
      p95FrameMs: percentile(durations, 0.95),
      cooldownRemainingMs: remaining,
      cooldownRemaining: remaining,
    };
  }

  function sample(frameTimeMs: number): QualityTier | null {
    if (!Number.isFinite(frameTimeMs) || frameTimeMs <= 0) return null;
    elapsedMs += frameTimeMs;
    window.push({ endMs: elapsedMs, ms: frameTimeMs });
    const cutoff = elapsedMs - windowMs;
    while (window.length > 0 && window[0].endMs <= cutoff) window.shift();
    if (tier === 'low') return null;
    if (elapsedMs + 1e-9 < windowMs) return null;
    const windowDurationMs = window.reduce((sum, entry) => sum + entry.ms, 0);
    if (windowDurationMs + 1e-6 < windowMs) return null;
    if (lastDowngradeAtMs !== null && elapsedMs - lastDowngradeAtMs < cooldownMs) return null;
    const sorted = window.map((entry) => entry.ms).sort((a, b) => a - b);
    if (percentile(sorted, 0.75) <= thresholdMs) return null;
    tier = tier === 'high' ? 'medium' : 'low';
    lastDowngradeAtMs = elapsedMs;
    return tier;
  }

  return {
    sample,
    injectFrameDurations(durationsS) {
      let last: QualityTier | null = null;
      for (const durationS of durationsS) {
        const suggested = sample(Number.isFinite(durationS) ? durationS * 1000 : NaN);
        if (suggested !== null) last = suggested;
      }
      return last;
    },
    reset() {
      tier = initial;
      elapsedMs = 0;
      lastDowngradeAtMs = null;
      window.length = 0;
    },
    setTier(nextTier) {
      if (nextTier === tier) return;
      tier = nextTier;
      elapsedMs = 0;
      lastDowngradeAtMs = null;
      window.length = 0;
    },
    getSnapshot: snapshot,
  };
}
