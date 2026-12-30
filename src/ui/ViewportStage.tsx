import { useRef, type ReactNode } from 'react';
import type { AppAction, AppState, FlightState } from '../shared/contracts';
import { HudOverlay } from './HudOverlay';
import { StagePreview } from './StagePreview';
import { PausedBadge } from './states/PausedBadge';

const WHATIF_TEXT = 'WHAT-IF 假设推演（非 J-36 已验证性能）：公开影像仅支持 P2 喷口外观，不支持该机动行为或性能。';
const M3_TEXT = '物理研究对照：当前假设参数下重点观察诱导阻力与速度衰减；分析报道认为其原始设计偏重直线性能、航程与载荷。';

export interface ViewportStageProps {
  state: AppState;
  telemetry: FlightState | null;
  dispatch: (action: AppAction) => void;
  runtimeSlot?: ReactNode;
}

export function ViewportStage({ state, telemetry, dispatch, runtimeSlot }: ViewportStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const status = state.lastManeuver.status;
  const active = status === 'running' || status === 'paused';
  const showWhatIf = state.mode === 'maneuver' && state.lastManeuver.id === 'M4' && active && state.error === null;
  const showM3 = state.mode === 'maneuver' && (state.selectedManeuverId === 'M3' || (state.lastManeuver.id === 'M3' && active)) && state.error === null;
  const hasRuntimeSlot = runtimeSlot !== undefined && runtimeSlot !== null;
  const runtimeVisible = state.runtimeAvailable && hasRuntimeSlot;
  return (
    <div
      ref={stageRef}
      className="viewport-stage"
      data-testid="viewport-stage"
      data-runtime-ready={state.runtimeAvailable ? 'true' : 'false'}
      tabIndex={0}
      data-flight-keys="true"
      aria-label="三维飞行场景，聚焦时可使用方向键驾驶"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('button,a,input,select,textarea,[role="button"]')) return;
        stageRef.current?.focus({ preventScroll: true });
      }}
    >
      {hasRuntimeSlot ? (
        <div className={`runtime-slot${runtimeVisible ? '' : ' is-hidden'}`} aria-hidden={runtimeVisible ? undefined : true}>
          {runtimeSlot}
        </div>
      ) : null}
      {!runtimeVisible ? <div className="stage-backdrop" aria-hidden="true" /> : null}
      <div className="stage-clear">
        {runtimeVisible ? null : <StagePreview />}
        <HudOverlay
          telemetry={telemetry}
          visible={state.hudVisible}
          evidenceLens={state.evidenceLens}
          onCloseLens={() => dispatch({ type: 'SET_EVIDENCE_LENS', mode: 'off' })}
        />
        {(showWhatIf || showM3) ? (
          <div className="stage-alert-stack">
            {showWhatIf ? <div className="alert-banner alert-banner--whatif" data-testid="whatif-banner" role="note"><span className="alert-banner__tag">WHAT-IF</span><p>{WHATIF_TEXT}</p></div> : null}
            {showM3 ? <div className="alert-banner alert-banner--m3" data-testid="m3-notice-banner" role="note"><span className="alert-banner__tag">PHYSICS STUDY</span><p>{M3_TEXT}</p></div> : null}
          </div>
        ) : null}
        <PausedBadge paused={state.paused && state.error === null} />
        <div className="stage-watermark" data-testid="provenance-watermark">
          <span>UNOFFICIAL RECONSTRUCTION</span>
          <span className="stage-watermark__zh">非官方重建 · 公开影像研究</span>
        </div>
      </div>
    </div>
  );
}
