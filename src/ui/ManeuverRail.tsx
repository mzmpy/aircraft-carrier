import { useEffect, useRef } from 'react';
import type { AppAction, AppState, ManeuverMeta, ManeuverRunState, ScenePort } from '../shared/contracts';
import { MANEUVER_CATALOG } from '../shared/contracts';
import { GradeBadge } from './SourcesSheet';
import { InspectionPanel } from './InspectionPanel';

export interface RailCommonProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
  run: ManeuverRunState | null;
  scene: ScenePort;
  onOpenSource: (sourceId?: string | null) => void;
}

const CAMERA_SEGMENTS = [
  ['0–11 s', '地面长焦通场', 'CAM 01 · LONG LENS'],
  ['11–23 s', '尾后 3/4 · 三组 2D 喷口', 'CAM 02 · AFT QUARTER'],
  ['23–35 s', '高空云上与地平线侧影', 'CAM 03 · HIGH SILHOUETTE'],
  ['35–48 s', '俯视改型三角平面形', 'CAM 04 · PLANFORM'],
];

const ASSIST_ITEMS: Array<[keyof AppState['manualSettings'], string, string]> = [
  ['attitudeAssist', '姿态辅助', 'ATTITUDE ASSIST'],
  ['autoCoordination', '自动协调', 'AUTO COORDINATION'],
  ['envelopeProtection', '包线保护', 'ENVELOPE PROTECTION'],
];

const KEY_HINTS: Array<[string, string]> = [
  ['W / S', '推杆低头 / 拉杆抬头'],
  ['A / D', '左滚 / 右滚'],
  ['Q / E', '左偏航 / 右偏航'],
  ['= / -', '油门增 / 减'],
  ['X · B · G', '加力 · 减速板 · 起落架'],
  ['P', '暂停 / 继续'],
];

function useSelectIntoView(selectedId: string, enabled: boolean, reducedMotion: boolean) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setTimeout(() => {
      const container = containerRef.current;
      const card = container?.querySelector<HTMLElement>(`[data-maneuver-id="${selectedId}"]`);
      if (card && container && typeof container.scrollTo === 'function') {
        const top = Math.max(0, card.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 6);
        container.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [selectedId, enabled, reducedMotion]);
  return containerRef;
}

export function AttractRailContent({ state, dispatch, scene }: Pick<RailCommonProps, 'state' | 'dispatch' | 'scene'>) {
  return (
    <div className="attract-rail chamfer-panel">
      <div className="rail-heading">
        <div><span className="eyebrow">CAMERA DIRECTOR / ATTRACT</span><h2>靶场镜头导览</h2></div>
        <span className="rail-count">4 SEGMENTS</span>
      </div>
      <p className="rail-lead">巡航演出由闭环自动驾驶驱动。镜头只改变观察位置，飞行始终由气动与推力计算，切换机位不重置轨迹。</p>
      {state.runtimeAvailable ? (
        <div className="cam-preview-stamp"><span className="hatch-chip hatch-chip--amber">● LIVE DIRECTOR</span><span>相机随仿真时间自动切镜</span></div>
      ) : (
        <div className="cam-preview-stamp"><span className="hatch-chip hatch-chip--amber">▨ SHELL PREVIEW</span><span>镜头导演端口尚未接入</span></div>
      )}
      {state.reducedMotionEffective ? (
        <div className="reduced-camera-note">
          <strong>固定追踪机位</strong>
          <p>减少动态已启用：不自动切镜、无摇摄。需要换视角时由你按下按钮。</p>
        </div>
      ) : (
        <ol className="camera-segment-list">
          {CAMERA_SEGMENTS.map(([time, name, code]) => (
            <li key={time}><span className="camera-segment__time">{time}</span><span className="camera-segment__name"><strong>{name}</strong><small>{code}</small></span></li>
          ))}
        </ol>
      )}
      <div className="rail-actions">
        <button type="button" className="primary-button" data-testid="skip-intro" onClick={() => scene.skipIntro()}>跳过运镜</button>
        <button type="button" className="secondary-button" onClick={() => dispatch({ type: 'SET_MODE', mode: 'manual' })}>切至手动驾驶</button>
      </div>
      <div className="rail-note-box">
        <span className="eyebrow">NOTE / PHYSICS FIRST</span>
        <p>{state.runtimeAvailable
          ? '跳过运镜会把相机切到追尾追踪机位，飞行轨迹不重置；用户选择机位或接管输入始终优先。'
          : '跳过运镜只请求相机导演进入手动接管；在壳层预览态里调用被安全记录，不会伪造飞行输出。'}</p>
      </div>
    </div>
  );
}

export function ManualRailContent({ state, dispatch }: Pick<RailCommonProps, 'state' | 'dispatch'>) {
  return (
    <div className="manual-rail chamfer-panel">
      <div className="rail-heading">
        <div><span className="eyebrow">PILOT LAB / MANUAL</span><h2>驾驶台辅助与配平</h2></div>
        <span className="rail-count">SAS / SIM</span>
      </div>
      <p className="rail-lead">辅助开关只改变控制律，不直接写姿态。真实手动杆量由整合层的键盘/触控输入管理器送入同一 ControlInput 通道。</p>
      <div className="manual-throttle-ref" aria-hidden="true">
        <div className="manual-throttle-ruler">
          {Array.from({ length: 11 }, (_, i) => i).map((i) => <span key={i} className={i === 0 || i === 5 || i === 10 ? 'is-major' : undefined} />)}
          <i className="manual-throttle-gate" />
        </div>
        <div><strong>油门静态标尺</strong><span>100% → 0 · 85% MIL 门限 · 加力段</span><small>仅供操作参考，不是实时读数</small></div>
      </div>
      <div className="assist-list">
        {ASSIST_ITEMS.map(([key, label, code]) => (
          <button
            key={key}
            type="button"
            className="assist-toggle"
            aria-pressed={Boolean(state.manualSettings[key])}
            onClick={() => dispatch({ type: 'SET_MANUAL_ASSIST', patch: { [key]: !state.manualSettings[key] } })}
          >
            <span className="assist-toggle__led" aria-hidden="true" />
            <span><strong>{label}</strong><small>{code}</small></span>
            <span className="assist-toggle__state">{state.manualSettings[key] ? 'ON' : 'OFF'}</span>
          </button>
        ))}
      </div>
      <div className="manual-key-hints">
        <span className="eyebrow">CONTROL STRIP / KEY REFERENCE</span>
        <dl>{KEY_HINTS.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
      </div>
    </div>
  );
}

function ManeuverDetail({ meta, state, run, dispatch, onOpenSource }: { meta: ManeuverMeta } & Omit<RailCommonProps, 'scene'>) {
  const last = state.lastManeuver;
  const sameRun = last.id === meta.id;
  const status = sameRun ? last.status : 'idle';
  const active = status === 'running' || status === 'paused';
  const terminal = sameRun && (status === 'completed' || status === 'aborted' || status === 'failed');
  const progress = sameRun ? Math.min(1, Math.max(0, last.progress01)) : 0;
  const ready = state.boot.phase === 'ready';
  const currentPhaseId = sameRun ? last.phaseId : null;
  const estimatedTas = Math.round(meta.entry.mach * 340);
  const statusLabel = !sameRun || status === 'idle' ? '待开始' : status === 'running' ? (state.paused ? '暂停中' : '运行中') : status === 'paused' ? '暂停中' : status === 'completed' ? '完成' : status === 'aborted' ? '已中止' : '失败';
  const metrics = terminal && run && run.maneuverId === meta.id ? run.metrics : null;
  return (
    <div className="maneuver-detail" data-maneuver-detail={meta.id}>
      <div className="maneuver-detail__statusline">
        <span className={`run-status run-status--${status}`}><i aria-hidden="true" />{statusLabel}</span>
        <span className="maneuver-detail__en">{meta.nameEn.toUpperCase()}</span>
      </div>

      <div className="entry-grid" aria-label="初始场景参数 SIM">
        <div className="entry-grid__caption"><span>初始场景参数</span><span className="hatch-chip hatch-chip--amber">SIM</span></div>
        <div><span>高度 MSL</span><strong>{meta.entry.startPositionWorldM.y.toLocaleString('en-US')} m</strong></div>
        <div><span>进入 Mach / TAS≈</span><strong>M {meta.entry.mach.toFixed(2)} / {estimatedTas} m/s</strong></div>
        <div><span>构型</span><strong>{meta.entry.gearDown ? '起落架已放下' : '起落架收起'}</strong></div>
        <div><span>初始油门</span><strong>{Math.round(meta.entry.throttle * 100)}%</strong></div>
        <div><span>加力指令</span><strong>{meta.entry.afterburner > 0 ? '允许 · 假设' : '关闭'}</strong></div>
        <div><span>航向</span><strong>{meta.entry.headingDeg}°</strong></div>
      </div>
      <p className="entry-caption">TAS≈ 用 340 m/s 声速粗估，仅说明进入量级；不是实测包线。</p>

      <div className="phase-track" aria-label="动作与阶段轨">
        <div className="phase-track__head"><span className="eyebrow">SEQUENCE / PHASES</span><span className="phase-track__progress"><span className="phase-progress"><i style={{ width: `${progress * 100}%` }} /></span><b>{Math.round(progress * 100)}%</b></span></div>
        <ol>
          {meta.phases.map((phase, index) => {
            const isActive = active && currentPhaseId === phase.id;
            const isDone = status === 'completed' || (active && currentPhaseId !== null && meta.phases.findIndex((p) => p.id === currentPhaseId) > index);
            return (
              <li key={phase.id} className={isActive ? 'is-active' : isDone ? 'is-done' : undefined}>
                <span className="phase-node" aria-hidden="true">{isDone ? '✓' : isActive ? '●' : '○'}</span>
                <span className="phase-name">{phase.labelZh}</span>
                <span className="phase-duration">{phase.expectedDurationS}s</span>
                {isActive ? <span className="phase-now">进行中</span> : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="maneuver-actions">
        <button type="button" className="primary-button" data-testid="maneuver-start" disabled={!ready} onClick={() => dispatch({ type: 'MANEUVER_START' })}>{active ? '重新开始' : '开始试验'}</button>
        <button type="button" className="secondary-button" data-testid="maneuver-reset" disabled={!ready} onClick={() => dispatch({ type: 'MANEUVER_RESET' })}>复位</button>
        {active ? (
          <>
            <button type="button" className="danger-button" data-testid="maneuver-abort" onClick={() => dispatch({ type: 'MANEUVER_ABORT', recover: true })}><span aria-hidden="true">▲</span>中止并改出</button>
            <button type="button" className="secondary-button" data-testid="maneuver-pause" aria-pressed={state.paused} onClick={() => dispatch({ type: 'SET_PAUSED', paused: !state.paused })}>{state.paused ? '继续' : '暂停'}</button>
          </>
        ) : null}
      </div>
      {!ready ? <p className="action-reason">三维机体正在构建…</p> : null}

      {terminal ? (
        <section className="maneuver-summary" data-testid="maneuver-summary" aria-label="本次仿真统计">
          <div className="maneuver-summary__head"><span className="eyebrow">RUN STATISTICS · SIM</span><GradeBadge grade={meta.evidenceGrade} label={meta.badgeZh} /></div>
          <div className="metrics-strip">
            <div><span>峰值 G</span><strong>{metrics ? metrics.maxNormalG.toFixed(2) : '--'}</strong></div>
            <div><span>峰值 |AOA|</span><strong>{metrics ? metrics.maxAbsAoaDeg.toFixed(1) + '°' : '--'}</strong></div>
            <div><span>末速</span><strong>{metrics ? metrics.currentAirspeedMps.toFixed(1) + ' m/s' : '--'}</strong></div>
            <div><span>高度范围</span><strong>{metrics ? Math.round(metrics.minAltitudeM).toLocaleString('en-US') + '–' + Math.round(metrics.maxAltitudeM).toLocaleString('en-US') + ' m' : '--'}</strong></div>
            <div><span>Δ 比机械能</span><strong>{metrics ? (metrics.deltaSpecificEnergyJPerKg > 0 ? '+' : '') + Math.round(metrics.deltaSpecificEnergyJPerKg).toLocaleString('en-US') + ' J/kg' : '--'}</strong></div>
          </div>
          {meta.id === 'M4' ? <p className="whatif-footnote">WHAT-IF · 非 J-36 已验证性能</p> : null}
          <p className="summary-footnote">以上数值为本仿真在明示假设参数与闭环控制器下的计算结果，不代表 J-36 的真实飞行包线或官方数据。</p>
        </section>
      ) : null}

      <div className="evidence-columns">
        <section className="evidence-col evidence-col--observed" aria-label="影像或调研支持">
          <span className="evidence-col__tag">影像 / 调研支持</span>
          <p>{meta.summaryZh}</p>
          <div className="source-chip-row">
            {meta.sourceIds.map((id) => <button key={id} type="button" className="source-chip" onClick={() => onOpenSource(id)} aria-label={`打开来源 ${id}`}>{id} ↗</button>)}
          </div>
        </section>
        <section className="evidence-col evidence-col--sim" data-sim="true" aria-label="仿真假设">
          <span className="evidence-col__tag">仿真假设 SIM</span>
          <p>{meta.uncertaintyZh}</p>
          <ul>{meta.assumptionsZh.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
        </section>
      </div>
    </div>
  );
}

export function ManeuverRail({ state, dispatch, run, scene, onOpenSource }: RailCommonProps) {
  const selectedMeta = MANEUVER_CATALOG.find((item) => item.id === state.selectedManeuverId) ?? MANEUVER_CATALOG[0];
  const listRef = useSelectIntoView(state.selectedManeuverId, state.mode === 'maneuver', state.reducedMotionEffective);
  let content;
  if (state.mode === 'attract') content = <AttractRailContent state={state} dispatch={dispatch} scene={scene} />;
  else if (state.mode === 'manual') content = <ManualRailContent state={state} dispatch={dispatch} />;
  else if (state.mode === 'inspect') content = <InspectionPanel state={state} dispatch={dispatch} onOpenSource={onOpenSource} />;
  else content = (
    <>
      <div className="rail-heading">
        <div><span className="eyebrow">TEST CARDS / M-LAB</span><h2>试飞科目测试卡</h2></div>
        <span className="rail-count">06 ITEMS</span>
      </div>
      <p className="rail-lead">先选测试卡，再按“开始试验”。选中不等于启动；每次运行都由同一物理引擎按 SIM 假设计算。</p>
      <div className="card-stack">
        {MANEUVER_CATALOG.map((meta) => {
          const isSelected = meta.id === state.selectedManeuverId;
          return (
            <article
              key={meta.id}
              className="maneuver-card"
              data-testid={`maneuver-card-${meta.id}`}
              data-maneuver-id={meta.id}
              data-selected={isSelected ? 'true' : 'false'}
              data-evidence-grade={meta.evidenceGrade}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button,a,input,select')) return;
                if (!isSelected) dispatch({ type: 'SELECT_MANEUVER', id: meta.id });
              }}
            >
              <button type="button" className="card-select" aria-pressed={isSelected} onClick={() => dispatch({ type: 'SELECT_MANEUVER', id: meta.id })}>
                <span className="card-index" aria-hidden="true"><strong>{meta.id}</strong><i>{meta.evidenceGrade === 'A' ? '●' : meta.evidenceGrade === 'C' ? '◆' : '□'}</i></span>
                <span className="card-heading">
                  <span className="card-badge-line"><GradeBadge grade={meta.evidenceGrade} label={meta.badgeZh} />{meta.hardwareEvidenceGrade === 'A' ? <span className="hardware-chip" data-evidence-grade="A">硬件外形 A</span> : null}</span>
                  <strong className="card-title">{meta.nameZh}</strong>
                  {!isSelected ? <span className="card-blurb">{meta.summaryZh}</span> : null}
                </span>
                <span className="card-toggle" aria-hidden="true">{isSelected ? '−' : '+'}</span>
              </button>
              {isSelected ? <ManeuverDetail meta={meta} state={state} run={run} dispatch={dispatch} onOpenSource={onOpenSource} /> : null}
            </article>
          );
        })}
      </div>
    </>
  );
  return <aside ref={listRef} className="maneuver-rail" data-testid="maneuver-rail" aria-label={state.mode === 'inspect' ? '机体检视部件与台架' : '机动测试卡'}>{content}</aside>;
}

export function ManeuverChips({ state, dispatch }: Pick<RailCommonProps, 'state' | 'dispatch'>) {
  const chipsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const container = chipsRef.current;
    const button = container?.querySelector<HTMLElement>(`[data-chip-id="${state.selectedManeuverId}"]`);
    if (!container || !button || typeof container.scrollTo !== 'function') return;
    const c = container.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    if (b.left >= c.left && b.right <= c.right) return;
    container.scrollTo({ left: Math.max(0, container.scrollLeft + b.left - c.left - 8), behavior: state.reducedMotionEffective ? 'auto' : 'smooth' });
  }, [state.selectedManeuverId, state.reducedMotionEffective]);
  return (
    <div ref={chipsRef} className="maneuver-chips" data-testid="maneuver-rail" role="group" aria-label="选择机动科目">
      {MANEUVER_CATALOG.map((meta) => (
        <button
          key={meta.id}
          type="button"
          data-testid={`maneuver-card-${meta.id}`}
          data-chip-id={meta.id}
          aria-pressed={state.selectedManeuverId === meta.id}
          data-evidence-grade={meta.evidenceGrade}
          onClick={() => dispatch({ type: 'SELECT_MANEUVER', id: meta.id })}
        >
          <span className="chip-id">{meta.id}</span>
          <span className="chip-symbol" aria-hidden="true">{meta.evidenceGrade === 'A' ? '●' : meta.evidenceGrade === 'C' ? '◆' : '□'}</span>
          <span className="chip-name">{meta.nameZh.split(' / ')[0].slice(0, 6)}</span>
          <span className="sr-only">{meta.badgeZh}</span>
        </button>
      ))}
    </div>
  );
}

export function CompactRailContent({ state, dispatch, run, scene, onOpenSource }: RailCommonProps) {
  const selectedMeta = MANEUVER_CATALOG.find((item) => item.id === state.selectedManeuverId) ?? MANEUVER_CATALOG[0];
  if (state.mode === 'attract') return <AttractRailContent state={state} dispatch={dispatch} scene={scene} />;
  if (state.mode === 'manual') return <ManualRailContent state={state} dispatch={dispatch} />;
  if (state.mode === 'inspect') {
    return <div className="compact-inspect-hint"><span className="eyebrow">INSPECTION BENCH</span><h2>机体检视台架</h2><p>请在下方“部件”分段查看 24 项部件、来源与台架滑杆。</p><button type="button" className="secondary-button" onClick={() => dispatch({ type: 'INSPECT_SELECT_PART', partId: 'canopy' })}>选择座舱盖示例部件</button></div>;
  }
  return (
    <div className="compact-maneuver-detail">
      <div className="compact-card-head">
        <span className="card-index" aria-hidden="true"><strong>{selectedMeta.id}</strong><i>{selectedMeta.evidenceGrade === 'A' ? '●' : selectedMeta.evidenceGrade === 'C' ? '◆' : '□'}</i></span>
        <div className="card-heading">
          <span className="card-badge-line"><GradeBadge grade={selectedMeta.evidenceGrade} label={selectedMeta.badgeZh} />{selectedMeta.hardwareEvidenceGrade === 'A' ? <span className="hardware-chip" data-evidence-grade="A">硬件外形 A</span> : null}</span>
          <strong className="card-title">{selectedMeta.nameZh}</strong>
        </div>
      </div>
      <ManeuverDetail meta={selectedMeta} state={state} run={run} dispatch={dispatch} onOpenSource={onOpenSource} />
    </div>
  );
}

