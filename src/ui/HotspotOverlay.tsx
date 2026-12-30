import type { AppAction, AppState, AirframePartId, ScreenProjection } from '../shared/contracts';
import { EVIDENCE_GRADE_META, HOTSPOT_PART_IDS, PART_PROVENANCE } from '../shared/contracts';

export interface HotspotOverlayProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
  projectPart?: (partId: AirframePartId) => ScreenProjection | null;
}

/** Compact labels on a fixed 28 px target; selected, hover or focus reveals the full part label. */
export function HotspotOverlay({ state, dispatch, projectPart }: HotspotOverlayProps) {
  if (!projectPart || state.mode !== 'inspect' || !state.inspection.hotspotsVisible || !state.runtimeAvailable) return null;
  const selected = state.inspection.selectedPartId;
  const projected = HOTSPOT_PART_IDS.map((id) => ({ id, p: projectPart(id) }))
    .filter((entry) => entry.p !== null && entry.p.inFrustum && (!entry.p.occluded || entry.id === selected));
  if (projected.length === 0) return null;
  return (
    <div className="hotspot-layer" role="group" aria-label="机体部件热点（屏幕投影）">
      {projected.map(({ id, p }) => {
        const part = PART_PROVENANCE[id];
        const grade = part.grade;
        const isSelected = selected === id;
        const proj = p as ScreenProjection;
        return (
          <button
            key={id}
            type="button"
            className={`hotspot hotspot--${grade}${isSelected ? ' is-selected' : ''}`}
            data-testid={`hotspot-${id}`}
            data-evidence-grade={grade}
            aria-pressed={isSelected}
            aria-label={`检视部件：${part.labelZh}`}
            title={`${part.labelZh} · ${grade} ${EVIDENCE_GRADE_META[grade].labelZh}`}
            style={{ left: `${Math.round(proj.x)}px`, top: `${Math.round(proj.y)}px` }}
            onClick={() => dispatch({ type: 'INSPECT_SELECT_PART', partId: id })}
          >
            <span className="hotspot__target" aria-hidden="true">{EVIDENCE_GRADE_META[grade].symbol}<i /></span>
            <span className="hotspot__label">{part.labelZh}</span>
          </button>
        );
      })}
    </div>
  );
}
