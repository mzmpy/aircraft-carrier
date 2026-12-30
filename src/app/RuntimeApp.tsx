import { useSyncExternalStore, type ReactNode } from 'react';
import type {
  AirframePartId, AppController, AppState, FlightRuntimePort, FlightState, QualityTier, ScenePort, ScreenProjection,
} from '../shared/contracts';
import { AppShell } from '../ui/AppShell';
import { ErrorBoundary } from '../ui/states/ErrorBoundary';

export interface RuntimeAppProps {
  controller: AppController;
  flight: FlightRuntimePort;
  scene: ScenePort;
  runtimeSlot: ReactNode;
  getSamples: () => readonly FlightState[];
  subscribeSamples: (listener: () => void) => () => void;
  onExportCsv: (samples: readonly FlightState[]) => void;
  onRetryBoot?: () => void;
  onResetFlight?: () => void;
  onRetryQuality?: (quality: QualityTier) => void;
  projectPart?: (partId: AirframePartId) => ScreenProjection | null;
}

/** React bridge between the long-lived FlightExperience and the presentational shell. */
export function RuntimeApp({
  controller, flight, scene, runtimeSlot, getSamples, subscribeSamples, onExportCsv,
  onRetryBoot, onResetFlight, onRetryQuality, projectPart,
}: RuntimeAppProps) {
  const samples = useSyncExternalStore(subscribeSamples, getSamples, getSamples);
  return (
    <ErrorBoundary>
      <AppShell
      controller={controller}
      flight={flight}
      scene={scene}
      runtimeSlot={runtimeSlot}
      samples={samples}
      onExportCsv={onExportCsv}
      onRetryBoot={onRetryBoot}
      onResetFlight={onResetFlight}
      onRetryQuality={onRetryQuality}
      projectPart={projectPart}
      />
    </ErrorBoundary>
  );
}

export type RuntimeAppStateSnapshot = AppState;
