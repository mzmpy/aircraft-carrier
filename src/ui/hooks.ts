import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppState, AppStore, FlightRuntimePort, FlightState, ManeuverRunState } from '../shared/contracts';

/** Subscribe React to the synchronous external AppStore. */
export function useAppState(store: AppStore): AppState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Poll a flight port at no more than 20 Hz by default; never throws in preview mode. */
export function useThrottledTelemetry(port: FlightRuntimePort, intervalMs = 50): FlightState | null {
  const available = port.available;
  const [telemetry, setTelemetry] = useState<FlightState | null>(() => port.getSimState());
  useEffect(() => {
    const read = (): void => {
      try {
        const next = port.getSimState();
        setTelemetry((previous) => (previous === null && next === null ? previous : next));
      } catch {
        setTelemetry(null);
      }
    };
    read();
    if (!available) return undefined;
    const timer = setInterval(read, Math.max(16, intervalMs));
    return () => clearInterval(timer);
  }, [port, intervalMs, available]);
  return telemetry;
}

/** Low-rate maneuver run watcher (4 Hz max); avoids wiring a second 60 Hz state channel. */
export function useManeuverRun(port: FlightRuntimePort, intervalMs = 250): ManeuverRunState | null {
  const available = port.available;
  const [run, setRun] = useState<ManeuverRunState | null>(() => port.getManeuverRun());
  useEffect(() => {
    const read = (): void => {
      try {
        setRun(port.getManeuverRun());
      } catch {
        setRun(null);
      }
    };
    read();
    if (!available) return undefined;
    const timer = setInterval(read, Math.max(100, intervalMs));
    return () => clearInterval(timer);
  }, [port, intervalMs, available]);
  return run;
}
