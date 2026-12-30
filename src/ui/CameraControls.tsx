import type { AppAction, AppState, CameraMode, ScenePort } from '../shared/contracts';

const CAMERA_MODES: Array<[CameraMode, string, string]> = [
  ['cinematic', '演出', 'CIN'],
  ['chase', '尾追', 'CHS'],
  ['flyby', '长焦', 'FLY'],
  ['orbit', '环绕', 'ORB'],
  ['nose', '机头', 'NOS'],
];

export function CameraControls({ state, dispatch, scene }: { state: AppState; dispatch: (action: AppAction) => void; scene: ScenePort }) {
  return (
    <div className="camera-dock" role="group" aria-label="相机机位与微调">
      <div className="camera-dock__head"><span className="eyebrow">CAMERA / VIEW</span><span className="camera-dock__current">{state.cameraMode.toUpperCase()}</span></div>
      <div className="camera-modes" data-testid="camera-mode-group" role="group" aria-label="相机模式">
        {CAMERA_MODES.map(([mode, zh, code]) => (
          <button
            key={mode}
            type="button"
            data-testid={`camera-mode-${mode}`}
            aria-pressed={state.cameraMode === mode}
            title={`${zh} · ${code}`}
            onClick={() => dispatch({ type: 'SET_CAMERA_MODE', cameraMode: mode })}
          >
            <span>{zh}</span><small>{code}</small>
          </button>
        ))}
      </div>
      <div className="camera-nudges" role="group" aria-label="相机微调">
        <button type="button" data-testid="camera-nudge-left" aria-label="相机向左微调" onClick={() => scene.nudgeCamera(-8, 0, 1)}>◀</button>
        <button type="button" data-testid="camera-nudge-up" aria-label="相机向上微调" onClick={() => scene.nudgeCamera(0, 6, 1)}>▲</button>
        <button type="button" data-testid="camera-nudge-down" aria-label="相机向下微调" onClick={() => scene.nudgeCamera(0, -6, 1)}>▼</button>
        <button type="button" data-testid="camera-nudge-right" aria-label="相机向右微调" onClick={() => scene.nudgeCamera(8, 0, 1)}>▶</button>
        <span className="camera-nudges__divider" aria-hidden="true" />
        <button type="button" data-testid="camera-zoom-in" aria-label="相机拉近" onClick={() => scene.nudgeCamera(0, 0, 0.85)}>＋</button>
        <button type="button" data-testid="camera-zoom-out" aria-label="相机拉远" onClick={() => scene.nudgeCamera(0, 0, 1.18)}>－</button>
      </div>
    </div>
  );
}
