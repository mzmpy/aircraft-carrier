import type { AppAction, AppState, AirframePartId, SurfaceId } from '../shared/contracts';
import { AIRFRAME_PART_IDS, EVIDENCE_GRADE_META, PART_PROVENANCE, SOURCE_CITATIONS, SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS } from '../shared/contracts';
import { GradeBadge } from './SourcesSheet';

export interface InspectionPanelProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
  onOpenSource: (sourceId?: string | null) => void;
}

const ELVS = SURFACE_IDS.filter((id) => id.startsWith('elv-'));
const CTRS = SURFACE_IDS.filter((id) => id.startsWith('ctr-'));
const SBRS = SURFACE_IDS.filter((id) => id.startsWith('sbr-'));

type SurfaceValues = Partial<Record<SurfaceId, number>>;
const PRESETS: Array<{ id: string; label: string; values: SurfaceValues }> = [
  { id: 'neutral', label: '中立', values: Object.fromEntries(SURFACE_IDS.map((id) => [id, 0])) },
  {
    id: 'nose-up', label: '抬头',
    values: { ...Object.fromEntries(ELVS.map((id) => [id, -18])), ...Object.fromEntries(CTRS.map((id) => [id, -10])), ...Object.fromEntries(SBRS.map((id) => [id, 0])) },
  },
  {
    id: 'nose-down', label: '低头',
    values: { ...Object.fromEntries(ELVS.map((id) => [id, 16])), ...Object.fromEntries(CTRS.map((id) => [id, 8])), ...Object.fromEntries(SBRS.map((id) => [id, 0])) },
  },
  {
    id: 'roll-left', label: '左滚',
    values: { ...Object.fromEntries(SURFACE_IDS.map((id) => [id, 0])), ...Object.fromEntries(ELVS.filter((id) => id.includes('-l-')).map((id) => [id, -14])), ...Object.fromEntries(ELVS.filter((id) => id.includes('-r-')).map((id) => [id, 14])) },
  },
  {
    id: 'roll-right', label: '右滚',
    values: { ...Object.fromEntries(SURFACE_IDS.map((id) => [id, 0])), ...Object.fromEntries(ELVS.filter((id) => id.includes('-l-')).map((id) => [id, 14])), ...Object.fromEntries(ELVS.filter((id) => id.includes('-r-')).map((id) => [id, -14])) },
  },
  {
    id: 'airbrake', label: '全减速板',
    values: { ...Object.fromEntries(SURFACE_IDS.map((id) => [id, 0])), ...Object.fromEntries(SBRS.map((id) => [id, 50])) },
  },
];

interface SurfaceGroup {
  id: string;
  label: string;
  ids: readonly SurfaceId[];
  min: number;
  max: number;
}

const SURFACE_GROUPS: readonly SurfaceGroup[] = [
  { id: 'sbr-l', label: '左减速板组', ids: ['sbr-l-up', 'sbr-l-lo'], min: SURFACE_DEFLECTION_LIMITS_DEG['sbr-l-up'].min, max: SURFACE_DEFLECTION_LIMITS_DEG['sbr-l-up'].max },
  { id: 'sbr-r', label: '右减速板组', ids: ['sbr-r-up', 'sbr-r-lo'], min: SURFACE_DEFLECTION_LIMITS_DEG['sbr-r-up'].min, max: SURFACE_DEFLECTION_LIMITS_DEG['sbr-r-up'].max },
  { id: 'elv-l', label: '左升降副翼组', ids: ELVS.filter((id) => id.includes('-l-')), min: -25, max: 25 },
  { id: 'elv-r', label: '右升降副翼组', ids: ELVS.filter((id) => id.includes('-r-')), min: -25, max: 25 },
  { id: 'ctr', label: '中央升降副翼组', ids: CTRS, min: -25, max: 25 },
];

function sliderLabel(value: number | null, suffix = '%'): string {
  return value === null ? '跟随飞行 · 未覆盖' : `${Math.round(value * 100)}${suffix}`;
}

function surfaceGroupValue(state: AppState, group: SurfaceGroup): number {
  const values = group.ids.map((id) => state.inspection.surfaceOverridesDeg[id]).filter((value): value is number => typeof value === 'number');
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function InspectionPanel({ state, dispatch, onOpenSource }: InspectionPanelProps) {
  const insp = state.inspection;
  const selected = insp.selectedPartId;
  const provenance = selected ? PART_PROVENANCE[selected] : null;
  const meta = provenance ? EVIDENCE_GRADE_META[provenance.grade] : null;
  const gearPct = insp.gearOverride01 === null ? 0 : Math.round(insp.gearOverride01 * 100);
  const canopyPct = Math.round(insp.canopyOpen01 * 100);
  const tvcPitch = insp.tvcPitchOverrideDeg ?? 0;
  const tvcYaw = insp.tvcYawOverrideDeg ?? 0;
  const applyPreset = (values: SurfaceValues): void => {
    for (const id of SURFACE_IDS) dispatch({ type: 'INSPECT_SET_SURFACE', id, deg: values[id] ?? 0 });
  };
  return (
    <div className="inspection-panel chamfer-panel">
      <div className="rail-heading">
        <div><span className="eyebrow">AIRFRAME INSPECTION / P2</span><h2>机体检视台架</h2></div>
        <span className="rail-count">24 PARTS</span>
      </div>
      <p className="rail-lead">{state.runtimeAvailable
        ? '拖动空白舞台环绕观察，滚轮缩放；点击 3D 热点或下方清单查看证据。台架覆盖只作用于检视状态，不写入飞行物理。'
        : '三维模型尚未接入；部件清单、证据、台架覆盖与状态已按真实接口就绪。此处只作检视，不改变飞行物理。'}</p>

      <div className="part-list" data-testid="inspect-part-list" role="group" aria-label="可检视机体部件（24 项）">
        {AIRFRAME_PART_IDS.map((id: AirframePartId) => {
          const part = PART_PROVENANCE[id];
          return (
            <button
              key={id}
              type="button"
              className="part-option"
              data-testid={`part-option-${id}`}
              data-evidence-grade={part.grade}
              aria-pressed={selected === id}
              onClick={() => dispatch({ type: 'INSPECT_SELECT_PART', partId: id })}
            >
              <span className="part-option__symbol" aria-hidden="true">{EVIDENCE_GRADE_META[part.grade].symbol}</span>
              <span className="part-option__label">{part.labelZh}</span>
            </button>
          );
        })}
      </div>

      {selected && provenance && meta ? (
        <section className="part-detail" aria-label="选中部件详情">
          <div className="part-detail__top">
            <GradeBadge grade={provenance.grade} />
            <span className="part-detail__id">{selected}</span>
          </div>
          <h3>{provenance.labelZh}</h3>
          <p>{provenance.detailZh}</p>
          <div className="uncertainty-box"><strong>边界与未知</strong><p>{provenance.uncertaintyZh}</p></div>
          <div className="part-detail__sources">
            {provenance.sourceIds.map((sid) => {
              const source = SOURCE_CITATIONS.find((item) => item.id === sid);
              if (!source) return null;
              return (
                <a key={sid} href={source.url} target="_blank" rel="noopener noreferrer">
                  {sid} · {source.publisher.split(' (')[0]} ↗
                </a>
              );
            })}
          </div>
          <div className="part-detail__actions">
            <button type="button" className="secondary-button" onClick={() => dispatch({ type: 'INSPECT_SELECT_PART', partId: selected })}>定位到此部件</button>
            <button type="button" className="text-button" onClick={() => onOpenSource(provenance.sourceIds[0] ?? null)}>在来源抽屉查看</button>
          </div>
        </section>
      ) : (
        <p className="part-empty">从上方 24 项部件清单选择一个部件，查看其证据等级、来源链接、边界与未知。</p>
      )}

      <section className="rig-section" aria-labelledby="rig-controls-title">
        <div className="section-rulehead"><span className="eyebrow">BENCH / OVERRIDES</span><span id="rig-controls-title" className="section-rulehead__hint">台架控制</span></div>

        <div className="rig-row">
          <label htmlFor="gear-slider"><span>起落架</span><output htmlFor="gear-slider">{sliderLabel(insp.gearOverride01)}</output></label>
          <div className="rig-input-line">
            <input id="gear-slider" data-testid="gear-slider" aria-label="起落架覆盖位置，百分比" type="range" min={0} max={100} step={1} value={gearPct} onChange={(event) => dispatch({ type: 'INSPECT_SET_GEAR', position01: Number(event.target.value) / 100 })} />
            {insp.gearOverride01 !== null ? <button type="button" className="reset-mini" onClick={() => dispatch({ type: 'INSPECT_SET_GEAR', position01: null })}>跟随</button> : null}
          </div>
        </div>
        <div className="rig-row">
          <label htmlFor="canopy-slider"><span>座舱盖</span><output htmlFor="canopy-slider">{canopyPct}%</output></label>
          <input id="canopy-slider" data-testid="canopy-slider" aria-label="座舱盖开度，百分比" type="range" min={0} max={100} step={1} value={canopyPct} onChange={(event) => dispatch({ type: 'INSPECT_SET_CANOPY', open01: Number(event.target.value) / 100 })} />
          <small className="rig-note">通用后铰链 SIM 假设</small>
        </div>
        <div className="rig-row rig-row--split">
          <div>
            <label htmlFor="tvc-pitch-slider"><span>TVC 俯仰</span><output htmlFor="tvc-pitch-slider">{insp.tvcPitchOverrideDeg === null ? '跟随' : `${tvcPitch > 0 ? '+' : ''}${tvcPitch.toFixed(1)}°`}</output></label>
            <input id="tvc-pitch-slider" data-testid="tvc-pitch-slider" aria-label="TVC 俯仰覆盖角，度" type="range" min={-15} max={15} step={0.5} value={tvcPitch} onChange={(event) => dispatch({ type: 'INSPECT_SET_TVC', pitchDeg: Number(event.target.value) })} />
          </div>
          <div>
            <label htmlFor="tvc-yaw-slider"><span>TVC 偏航</span><output htmlFor="tvc-yaw-slider">{insp.tvcYawOverrideDeg === null ? '跟随' : `${tvcYaw > 0 ? '+' : ''}${tvcYaw.toFixed(1)}°`}</output></label>
            <input id="tvc-yaw-slider" data-testid="tvc-yaw-slider" aria-label="TVC 偏航覆盖角，度" type="range" min={-10} max={10} step={0.5} value={tvcYaw} onChange={(event) => dispatch({ type: 'INSPECT_SET_TVC', yawDeg: Number(event.target.value) })} />
          </div>
        </div>

        <div className="preset-block">
          <span className="preset-title">控制面预设 <small>SURFACE PRESETS · SIM</small></span>
          <div className="preset-grid">
            {PRESETS.map((preset) => (
              <button key={preset.id} type="button" className="preset-button" data-testid={`surface-preset-${preset.id}`} onClick={() => applyPreset(preset.values)}>{preset.label}</button>
            ))}
          </div>
        </div>

        <div className="surface-group-block">
          <span className="preset-title">分组滑杆 <small>GROUP SURFACES · SIM</small></span>
          <div className="surface-group-grid">
            {SURFACE_GROUPS.map((group) => {
              const value = surfaceGroupValue(state, group);
              return (
                <div className="rig-row surface-group-row" key={group.id}>
                  <label htmlFor={`surface-group-${group.id}`}><span>{group.label}</span><output htmlFor={`surface-group-${group.id}`}>{value > 0 ? '+' : ''}{value.toFixed(1)}°</output></label>
                  <input
                    id={`surface-group-${group.id}`}
                    data-testid={`surface-group-${group.id}`}
                    aria-label={`${group.label}覆盖角，度`}
                    type="range" min={group.min} max={group.max} step={1} value={value}
                    onChange={(event) => {
                      const deg = Number(event.target.value);
                      for (const id of group.ids) dispatch({ type: 'INSPECT_SET_SURFACE', id, deg });
                    }}
                  />
                  <small className="rig-note">{group.ids.join(' · ')}</small>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rig-toggle-row">
          <button type="button" className="mini-toggle" data-testid="hotspots-toggle" aria-pressed={insp.hotspotsVisible} onClick={() => dispatch({ type: 'INSPECT_SET_HOTSPOTS', visible: !insp.hotspotsVisible })}><span className="mini-toggle__led" aria-hidden="true" />热点</button>
          <button type="button" className="mini-toggle" data-testid="evidence-lens-toggle" aria-pressed={state.evidenceLens === 'grade'} onClick={() => dispatch({ type: 'SET_EVIDENCE_LENS', mode: state.evidenceLens === 'grade' ? 'off' : 'grade' })}><span className="mini-toggle__led" aria-hidden="true" />证据透视</button>
          <button type="button" className="mini-toggle" data-testid="wireframe-toggle" aria-pressed={state.wireframe} onClick={() => dispatch({ type: 'SET_WIREFRAME', enabled: !state.wireframe })}><span className="mini-toggle__led" aria-hidden="true" />线框</button>
        </div>

        <div className="finish-row">
          <label htmlFor="finish-variant-select">涂装示意 <small>FINISH STUDY</small></label>
          <select id="finish-variant-select" data-testid="finish-variant-select" value={state.finishVariant} onChange={(event) => dispatch({ type: 'SET_FINISH_VARIANT', variant: event.target.value as AppState['finishVariant'] })}>
            <option value="p2-baseline">P2 基准灰</option>
            <option value="conformal-study">浅色共形区示意</option>
          </select>
          <small>涂装色值为示意，非实测。</small>
        </div>
        <button type="button" className="secondary-button rig-reset" data-testid="inspection-rig-reset" onClick={() => dispatch({ type: 'INSPECT_RESET_RIG' })}>重置检视台架</button>
      </section>
    </div>
  );
}
