import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AppShell } from './ui/AppShell';
import { ErrorBoundary } from './ui/states/ErrorBoundary';
import { createAppController } from './app/controller';
import { createStubFlightRuntimePort, createStubScenePort } from './app/ports';
import { loadPreferences, savePreferences } from './app/preferences';
import { createAppStore } from './app/store';
import { mountFlightExperience } from './app/orchestrator';
import type { AppController, AppState, FlightRuntimePort, ScenePort } from './shared/contracts';

export interface PreviewSession {
  store: ReturnType<typeof createAppStore>;
  controller: AppController;
  flight: FlightRuntimePort;
  scene: ScenePort;
}

/** Shell-preview session: real typed state and stub ports, never fabricated telemetry. */
export function createPreviewSession(): PreviewSession {
  const mediaReduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
  const prefs = loadPreferences();
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const showcase = params?.get('preview');
  const overrides: Partial<AppState> = {
    ...prefs,
    boot: { phase: 'ready', progress01: 1, labelZh: '就绪', detailZh: null },
    runtimeAvailable: false,
    systemReducedMotion: mediaReduced,
  };
  if (showcase === 'maneuver') {
    overrides.mode = 'maneuver';
    overrides.cameraMode = 'chase';
    overrides.selectedManeuverId = 'M6';
  } else if (showcase === 'inspect') {
    overrides.mode = 'inspect';
    overrides.cameraMode = 'orbit';
    overrides.paused = true;
  } else if (showcase === 'manual') {
    overrides.mode = 'manual';
    overrides.cameraMode = 'chase';
  }
  const store = createAppStore(overrides);
  const flight = createStubFlightRuntimePort();
  const scene = createStubScenePort();
  const controller = createAppController(store, flight, scene);
  return { store, controller, flight, scene };
}

export function App({ session }: { session?: PreviewSession } = {}) {
  const [internalSession] = useState<PreviewSession | null>(() => (session ? null : createPreviewSession()));
  const active = session ?? internalSession;
  if (!active) return null;
  return <PreviewApp session={active} />;
}

function PreviewApp({ session }: { session: PreviewSession }) {
  useEffect(() => {
    savePreferences(session.store.getState());
    return session.store.subscribe((next) => savePreferences(next));
  }, [session]);
  return (
    <ErrorBoundary>
      <div data-testid="scaffold-root" style={{ display: 'contents' }}>
        <AppShell controller={session.controller} flight={session.flight} scene={session.scene} />
        <span className="sr-only">RANGE-02 工程脚手架已就绪</span>
      </div>
    </ErrorBoundary>
  );
}

/** Mount the React application into a supplied container and return its root. */
export function mountApp(container: Element): Root {
  const root = createRoot(container);
  root.render(<App />);
  return root;
}

/** Production auto-mount: the real 6-DOF / airframe / environment experience. */
const rootElement = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (rootElement) {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  if (params?.get('shell') === '1') {
    mountApp(rootElement);
  } else {
    const experience = mountFlightExperience({ container: rootElement });
    void experience.start();
  }
}
