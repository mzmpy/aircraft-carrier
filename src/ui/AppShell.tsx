import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  AirframePartId,
  AppAction,
  AppController,
  AppState,
  FlightRuntimePort,
  FlightState,
  ManeuverRunState,
  QualityTier,
  ScenePort,
  ScreenProjection,
} from '../shared/contracts';
import { MANEUVER_CATALOG, TEST_IDS } from '../shared/contracts';
import { useAppState, useManeuverRun, useThrottledTelemetry } from './hooks';
import { TopInstrumentBar } from './TopInstrumentBar';
import { ProvenanceSubbar } from './ProvenanceSubbar';
import { ViewportStage } from './ViewportStage';
import { HotspotOverlay } from './HotspotOverlay';
import { ManeuverChips, ManeuverRail, CompactRailContent } from './ManeuverRail';
import { TelemetryBay, TelemetryCore } from './TelemetryBay';
import { EnvironmentControls } from './EnvironmentControls';
import { InspectionPanel } from './InspectionPanel';
import { CameraControls } from './CameraControls';
import { StripChartCanvas } from './StripChartCanvas';
import { TouchFlightControls } from './TouchFlightControls';
import { SourcesSheet } from './SourcesSheet';
import { HelpSheet } from './HelpSheet';
import { SettingsSheet } from './SettingsSheet';
import { LoadingOverlay } from './states/LoadingOverlay';
import { ErrorOverlay } from './states/ErrorOverlay';
import './../styles/fonts.css';
import './../styles/tokens.css';
import './../styles/app.css';
import './../styles/hud.css';
import './../styles/responsive.css';

export type AppLayout = 'wide' | 'medium' | 'tablet' | 'compact';
type Layout = AppLayout;
type CompactTab = 'test' | 'curves' | 'telemetry' | 'env' | 'parts';

export interface AppShellProps {
  controller: AppController;
  flight: FlightRuntimePort;
  scene: ScenePort;
  runtimeSlot?: ReactNode;
  samples?: readonly FlightState[];
  onExportCsv?: (samples: readonly FlightState[]) => void;
  onRetryBoot?: () => void;
  onResetFlight?: () => void;
  onRetryQuality?: (quality: QualityTier) => void;
  projectPart?: (partId: AirframePartId) => ScreenProjection | null;
}

const COMPACT_TABS: Array<[CompactTab, string]> = [['test', '试验'], ['telemetry', '遥测'], ['env', '环境'], ['parts', '部件']];
const TABLET_TABS: Array<[CompactTab, string]> = [['test', '试验'], ['curves', '曲线'], ['telemetry', '遥测'], ['env', '环境'], ['parts', '部件']];
const MODE_LABELS: Record<AppState['mode'], string> = { attract: '巡航演出', maneuver: '机动试验', manual: '手动驾驶', inspect: '机体检视' };

export function layoutForWidth(width: number): AppLayout {
  if (!Number.isFinite(width)) return 'wide';
  if (width >= 1280) return 'wide';
  if (width >= 1024) return 'medium';
  if (width >= 768) return 'tablet';
  return 'compact';
}

function useLayout(): Layout {
  const [layout, setLayout] = useState<Layout>(() => layoutForWidth(typeof window === 'undefined' ? 1440 : window.innerWidth));
  useEffect(() => {
    const onResize = (): void => setLayout(layoutForWidth(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return layout;
}

function telemetryMini(telemetry: FlightState | null): Array<[string, string]> {
  return [
    ['MACH', telemetry ? telemetry.mach.toFixed(2) : '--'],
    ['ALT', telemetry ? Math.round(telemetry.altitudeMSLM).toLocaleString('en-US') : '--'],
    ['G', telemetry ? telemetry.loadFactorG.toFixed(2) : '--'],
    ['AOA', telemetry ? (telemetry.alphaRad * 180 / Math.PI).toFixed(1) + '°' : '--'],
  ];
}

interface FieldNotesProps {
  state: AppState;
  run: ManeuverRunState | null;
  hasSamples: boolean;
  onExport: () => void;
  onAnnounce: () => void;
  dispatch: (action: AppAction) => void;
}

function FieldNotes({ state, run, hasSamples, onExport, onAnnounce, dispatch }: FieldNotesProps) {
  const meta = MANEUVER_CATALOG.find((item) => item.id === state.selectedManeuverId) ?? MANEUVER_CATALOG[0];
  const status = state.lastManeuver.id === meta.id ? state.lastManeuver.status : 'idle';
  const active = status === 'running' || status === 'paused';
  const phaseId = run?.phaseId ?? (state.lastManeuver.id === meta.id ? state.lastManeuver.phaseId : null);
  const phaseLabel = run?.phaseLabelZh ?? meta.phases.find((phase) => phase.id === phaseId)?.labelZh ?? null;
  let heading: string;
  let body: string;
  if (active) {
    heading = phaseLabel ? `${meta.id} · ${phaseLabel}` : `${meta.id} · 等待阶段同步`;
    body = run ? meta.expectedBehaviorZh : '已收到运行状态，但物理端口尚未返回 ManeuverRunState。壳层不会伪造阶段进度或气动解释。';
  } else if (state.mode === 'maneuver') {
    heading = `${meta.id} 待命 · ${meta.nameZh}`;
    body = meta.summaryZh;
  } else if (state.runtimeAvailable) {
    heading = state.mode === 'manual' ? '辅助手动 · 控制律实况' : state.mode === 'inspect' ? '机体检视 · 物理已冻结' : '闭环巡航 · 实况记录';
    body = '读数、姿态与轨迹均来自同一固定步长 6-DOF 飞行循环；机动栏中的预期、证据徽标与 WHAT-IF 警告始终保持可见。';
  } else {
    heading = '等待物理输出';
    body = '当前为壳层预览。接入后会在此显示当前阶段的物理实况注释，不预填速度、过载或轨迹数值。';
  }
  return (
    <section className="field-notes" aria-label="物理实况注释">
      <div className="field-notes__head"><span className="eyebrow">FIELD NOTE / SIM TRACE</span><span className="hatch-chip hatch-chip--amber">SIM</span></div>
      <div className="field-notes__body">
        <h3>{heading}</h3>
        <p>{body}</p>
      </div>
      <div className="field-notes__actions">
        <button type="button" className="small-button" data-testid="export-csv-button" disabled={!hasSamples} onClick={onExport} title={!hasSamples ? (state.runtimeAvailable ? '正在收集真实仿真样本，稍后可导出' : '等待真实遥测样本；预览态没有可导出的数据') : '导出最近 60 s 仿真遥测 CSV'}>导出 CSV</button>
        <button type="button" className="small-button" data-testid="telemetry-announce" onClick={onAnnounce}>播报遥测</button>
        <button type="button" className="small-button" data-testid="hud-visible-quickset" aria-pressed={state.hudVisible} onClick={() => dispatch({ type: 'SET_HUD_VISIBLE', visible: !state.hudVisible })}>{state.hudVisible ? '隐藏叠加' : '显示叠加'}</button>
      </div>
    </section>
  );
}

function CollapsedSummary({ state, telemetry, dispatch }: { state: AppState; telemetry: FlightState | null; dispatch: (action: AppAction) => void }) {
  const status = state.lastManeuver.id === state.selectedManeuverId && state.lastManeuver.status !== 'idle' ? MANEUVER_CATALOG.find((m) => m.id === state.lastManeuver.id)?.nameZh : '等待遥测端口';
  return (
    <div className="collapsed-summary">
      <dl className="collapsed-metrics">
        {telemetryMini(telemetry).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <div className="collapsed-status"><span className="truncate">{MODE_LABELS[state.mode]} · {status ?? '待命'}</span><button type="button" className="secondary-button" onClick={() => dispatch({ type: 'SET_MOBILE_DETENT', detent: 1 })}>展开 ›</button></div>
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  const { controller, flight, scene } = props;
  const store = controller.store;
  const state = useAppState(store);
  const telemetry = useThrottledTelemetry(flight);
  const run = useManeuverRun(flight);
  const layout = useLayout();
  const compact = layout === 'compact';
  const tablet = layout === 'tablet';
  const sheetLayout = compact || tablet;
  const [tabletCapsuleOpen, setTabletCapsuleOpen] = useState(false);
  const [compactTab, setCompactTab] = useState<CompactTab>('test');
  const [sheetTarget, setSheetTarget] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [telemetryAnnouncement, setTelemetryAnnouncement] = useState('');
  const [globalMessage, setGlobalMessage] = useState('');
  const backgroundRef = useRef<HTMLDivElement | null>(null);
  const previousLive = useRef<{ mode: AppState['mode']; phase: AppState['boot']['phase']; label: string; id: string | null; status: string; phaseId: string | null; paused: boolean } | null>(null);
  const dispatch = controller.dispatch;
  const samples = props.samples;
  const hasSamples = Boolean(samples && samples.length > 1);

  const openSheet = useCallback((sheet: 'sources' | 'help' | 'settings', target: string | null = null) => {
    setSheetTarget(sheet === 'sources' ? target : null);
    dispatch({ type: 'SET_ACTIVE_SHEET', sheet });
  }, [dispatch]);
  const closeSheet = useCallback(() => {
    setSheetTarget(null);
    dispatch({ type: 'SET_ACTIVE_SHEET', sheet: 'none' });
  }, [dispatch]);
  const openSource = useCallback((sourceId?: string | null) => openSheet('sources', sourceId ?? null), [openSheet]);
  const openSize = useCallback(() => openSheet('sources', 'size-conflict'), [openSheet]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent): void => { dispatch({ type: 'SYSTEM_REDUCED_MOTION', matches: event.matches }); };
    dispatch({ type: 'SYSTEM_REDUCED_MOTION', matches: media.matches });
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
    else if (typeof media.addListener === 'function') media.addListener(onChange);
    return () => {
      if (typeof media.removeEventListener === 'function') media.removeEventListener('change', onChange);
      else if (typeof media.removeListener === 'function') media.removeListener(onChange);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!sheetLayout) setMenuOpen(false);
  }, [sheetLayout]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (state.mode === 'inspect') setCompactTab('parts');
    else setCompactTab((tab) => (tab === 'parts' ? 'test' : tab));
  }, [state.mode]);

  useEffect(() => {
    if (!tablet) setTabletCapsuleOpen(false);
    if (!tablet && compactTab === 'curves') setCompactTab('telemetry');
  }, [tablet, compactTab]);

  useEffect(() => {
    const node = backgroundRef.current;
    if (!node) return;
    if (state.activeSheet !== 'none') {
      node.setAttribute('inert', '');
      node.setAttribute('aria-hidden', 'true');
    } else {
      node.removeAttribute('inert');
      node.removeAttribute('aria-hidden');
    }
  }, [state.activeSheet, layout]);

  useEffect(() => {
    const current = { mode: state.mode, phase: state.boot.phase, label: state.boot.labelZh, id: state.lastManeuver.id, status: state.lastManeuver.status, phaseId: state.lastManeuver.phaseId, paused: state.paused };
    const previous = previousLive.current;
    previousLive.current = current;
    if (!previous) return;
    let next = '';
    if (current.phase !== previous.phase) next = `加载阶段：${current.label}`;
    else if (current.mode !== previous.mode) next = `模式切换：${MODE_LABELS[current.mode]}`;
    else if (current.id !== previous.id || current.status !== previous.status) {
      if (current.id) next = `${current.id} 状态：${current.status}`;
    } else if (current.phaseId !== previous.phaseId && current.id) {
      const meta = MANEUVER_CATALOG.find((item) => item.id === current.id);
      const phase = meta?.phases.find((item) => item.id === current.phaseId);
      if (phase) next = `${current.id} 阶段：${phase.labelZh}`;
    } else if (current.paused !== previous.paused) next = current.paused ? '已暂停' : '继续';
    if (next) setGlobalMessage(next);
  }, [state.mode, state.boot.phase, state.boot.labelZh, state.lastManeuver.id, state.lastManeuver.status, state.lastManeuver.phaseId, state.paused]);

  const announceTelemetry = (): void => {
    if (!telemetry) {
      setTelemetryAnnouncement(state.runtimeAvailable ? '仿真遥测正在同步，请稍候再播报。' : '当前为壳层预览，物理引擎未接入；没有可播报的飞行遥测。');
      return;
    }
    setTelemetryAnnouncement(
      `高度${Math.round(telemetry.altitudeMSLM)}米，马赫${telemetry.mach.toFixed(2)}，迎角${(telemetry.alphaRad * 180 / Math.PI).toFixed(1)}度，过载${telemetry.loadFactorG.toFixed(2)}，空速${telemetry.airspeedMps.toFixed(0)}米每秒，机动${run?.maneuverId ?? state.selectedManeuverId}阶段${run?.phaseLabelZh ?? '待命'}。`,
    );
  };

  const handleExport = (): void => {
    if (samples && hasSamples && props.onExportCsv) props.onExportCsv(samples);
  };

  const handleRetryBoot = (): void => {
    if (props.onRetryBoot) { props.onRetryBoot(); return; }
    dispatch({ type: 'CLEAR_ERROR' });
    dispatch({ type: 'BOOT_PROGRESS', loading: { phase: 'boot', progress01: 0, labelZh: '初始化试验记录台', detailZh: null } });
  };
  const handleRetryQuality = (): void => {
    const next: QualityTier = state.quality === 'high' ? 'medium' : 'low';
    if (props.onRetryQuality) { props.onRetryQuality(next); return; }
    dispatch({ type: 'SET_QUALITY', quality: next });
    dispatch({ type: 'CLEAR_ERROR' });
    dispatch({ type: 'BOOT_READY' });
  };
  const handleResetFlight = (): void => {
    if (props.onResetFlight) { props.onResetFlight(); return; }
    flight.resetFlight();
    dispatch({ type: 'CLEAR_ERROR' });
    dispatch({ type: 'SET_MODE', mode: 'attract' });
    dispatch({ type: 'BOOT_READY' });
  };

  const skipToControls = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    const target = document.getElementById('flight-controls');
    target?.focus({ preventScroll: true });
  };

  const hasAlert = state.error !== null;
  const showLoading = state.error === null && state.boot.phase !== 'ready';
  const showChips = (compact && state.mobileDetent === 1 && state.mode === 'maneuver')
    || (tablet && state.mobileDetent !== 2 && state.mode === 'maneuver');
  const showTouch = sheetLayout && state.mode === 'manual' && state.mobileDetent !== 2;
  const touchBottom = state.mobileDetent === 0 ? 'calc(96px + env(safe-area-inset-bottom, 0px) + 12px)'
    : state.mobileDetent === 1 ? (state.mode === 'manual' ? 'calc(34vh + 12px)' : 'calc(34vh + 48px + 12px)')
    : 'calc(76vh + 12px)';
  const tabs = tablet ? TABLET_TABS : COMPACT_TABS;
  const thirdChannel = state.stripThirdChannel;
  const onThirdChannelChange = (channel: AppState['stripThirdChannel']): void => { dispatch({ type: 'SET_STRIP_THIRD_CHANNEL', channel }); };

  const header = (
    <header className="site-header">
      <TopInstrumentBar state={state} telemetry={telemetry} dispatch={dispatch} onOpenSheet={openSheet} menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      <ProvenanceSubbar onOpenSize={openSize} />
    </header>
  );

  const strip = (
    <div className="bottom-record">
      <StripChartCanvas samples={samples} paused={state.paused} runtimeAvailable={state.runtimeAvailable}
        thirdChannel={thirdChannel} onThirdChannelChange={onThirdChannelChange} />
      <FieldNotes state={state} run={run} hasSamples={hasSamples && Boolean(props.onExportCsv)} onExport={handleExport} onAnnounce={announceTelemetry} dispatch={dispatch} />
    </div>
  );

  const compactTelemetry = (
    <div className="compact-telemetry-wrap" data-testid={TEST_IDS.hudRoot} aria-label="飞行遥测" aria-live="off">
      <span className="bay-spine" aria-hidden="true" />
      <div className="telemetry-scroll">
        <TelemetryCore state={state} telemetry={telemetry} run={run} dispatch={dispatch} />
        <div className="compact-strip"><StripChartCanvas compact samples={samples} paused={state.paused} runtimeAvailable={state.runtimeAvailable}
          thirdChannel={thirdChannel} onThirdChannelChange={onThirdChannelChange} /></div>
      </div>
    </div>
  );

  const tabletCurves = (
    <div className="tablet-curves">
      <StripChartCanvas samples={samples} paused={state.paused} runtimeAvailable={state.runtimeAvailable}
        thirdChannel={thirdChannel} onThirdChannelChange={onThirdChannelChange} />
    </div>
  );

  const compactTabContent = (() => {
    if (compactTab === 'test') return <CompactRailContent state={state} dispatch={dispatch} run={run} scene={scene} onOpenSource={openSource} />;
    if (compactTab === 'curves') return tabletCurves;
    if (compactTab === 'telemetry') return compactTelemetry;
    if (compactTab === 'env') return (
      <div className="compact-env-wrap">
        <EnvironmentControls state={state} dispatch={dispatch} />
        <CameraControls state={state} dispatch={dispatch} scene={scene} />
      </div>
    );
    return <InspectionPanel state={state} dispatch={dispatch} onOpenSource={openSource} />;
  })();

  const mini = telemetryMini(telemetry).slice(0, 3);
  const tabletCapsule = (
    <aside className="tablet-capsule" data-testid="tablet-telemetry-capsule" data-open={tabletCapsuleOpen ? 'true' : 'false'} aria-label="可折叠遥测胶囊">
      <button type="button" className="tablet-capsule__toggle" data-testid="tablet-capsule-toggle" aria-expanded={tabletCapsuleOpen} aria-controls="tablet-capsule-body" onClick={() => setTabletCapsuleOpen((open) => !open)}>
        <span className="eyebrow">SIM TELEMETRY</span>
        {tabletCapsuleOpen ? <span className="tablet-capsule__hint">收起遥测</span> : (
          <span className="tablet-capsule__values">
            {mini.map(([label, value]) => <span key={label} data-testid={`tablet-capsule-${label.toLowerCase()}`}><small>{label}</small><strong>{value}</strong></span>)}
          </span>
        )}
      </button>
      <span className="tablet-capsule__provenance" data-testid="tablet-provenance">P2 · 非官方重建</span>
      <div id="tablet-capsule-body" className="tablet-capsule__body" data-testid="tablet-capsule-body" hidden={!tabletCapsuleOpen}>
        {tabletCapsuleOpen ? (
          <div className="telemetry-scroll">
            <TelemetryCore state={state} telemetry={telemetry} run={run} dispatch={dispatch} />
            <EnvironmentControls state={state} dispatch={dispatch} />
            <CameraControls state={state} dispatch={dispatch} scene={scene} />
          </div>
        ) : null}
      </div>
    </aside>
  );

  const bottomSheet = (
    <div className="compact-bottom">
      <section className="compact-sheet" aria-label="底部信息抽屉">
        <div className="compact-sheet__grab">
          <span className="eyebrow">FLIGHT TEST CONSOLE</span>
          <div className="detent-buttons" role="group" aria-label="底部抽屉高度">
            {([0, 1, 2] as const).map((detent) => (
              <button key={detent} type="button" data-testid={`mobile-detent-${detent}`} aria-pressed={state.mobileDetent === detent} onClick={() => dispatch({ type: 'SET_MOBILE_DETENT', detent })}>{detent === 0 ? '收起' : detent === 1 ? '半屏' : '展开'}</button>
            ))}
          </div>
        </div>
        {state.mobileDetent === 0 ? (
          <CollapsedSummary state={state} telemetry={telemetry} dispatch={dispatch} />
        ) : (
          <>
            <div className="compact-tabs" role="group" aria-label="底部信息分段">
              {tabs.map(([tab, label]) => (
                <button key={tab} type="button" data-testid={`mobile-tab-${tab}`} aria-pressed={compactTab === tab} onClick={() => setCompactTab(tab)}>{label}</button>
              ))}
            </div>
            {state.mobileDetent === 2 ? (
              <div className="expanded-view-bar"><span>展开查看 · 机体位于你的上方</span><button type="button" className="secondary-button" onClick={() => dispatch({ type: 'SET_MOBILE_DETENT', detent: 1 })}>收起查看飞机</button></div>
            ) : null}
            <div className="compact-sheet__content">{compactTabContent}</div>
          </>
        )}
      </section>
    </div>
  );

  return (
    <div
      className="app-root"
      data-testid={TEST_IDS.root}
      data-layout={layout}
      data-reduced-motion={state.reducedMotionEffective ? 'true' : 'false'}
      data-mode={state.mode}
      data-detent={state.mobileDetent}
      data-chips={showChips ? 'true' : 'false'}
      data-sheet-open={state.activeSheet !== 'none' ? 'true' : 'false'}
    >
      <a href="#flight-controls" className="skip-link" data-testid="skip-link" onClick={skipToControls}>跳到飞行控制</a>

      <div className="app-background" ref={backgroundRef}>
        {header}
        <ViewportStage state={state} telemetry={telemetry} dispatch={dispatch} runtimeSlot={props.runtimeSlot} />
        <HotspotOverlay state={state} dispatch={dispatch} projectPart={props.projectPart} />

        {!sheetLayout ? (
          <div className="workspace-layer">
            <ManeuverRail state={state} dispatch={dispatch} run={run} scene={scene} onOpenSource={openSource} />
            <section className="telemetry-bay" data-testid={TEST_IDS.hudRoot} aria-label="飞行遥测" aria-live="off">
              <span className="bay-spine" aria-hidden="true" />
              <div className="telemetry-scroll"><TelemetryBay state={state} telemetry={telemetry} run={run} dispatch={dispatch} /></div>
            </section>
            <div className="camera-dock-wrap"><CameraControls state={state} dispatch={dispatch} scene={scene} /></div>
            <div className="bottom-region">{strip}</div>
          </div>
        ) : (
          <div className={`compact-layer${tablet ? ' tablet-layer' : ''}`}>
            {tablet ? tabletCapsule : null}
            {showChips ? (tablet
              ? <div className="tablet-rail-wrap" data-testid="tablet-rail"><ManeuverChips state={state} dispatch={dispatch} /></div>
              : <ManeuverChips state={state} dispatch={dispatch} />) : null}
            {showTouch ? <div className="compact-touch-wrap" style={{ bottom: touchBottom }}><TouchFlightControls state={state} flight={flight} /></div> : null}
            {bottomSheet}
          </div>
        )}
      </div>

      {showLoading ? <LoadingOverlay boot={state.boot} /> : null}
      {hasAlert && state.error ? (
        <ErrorOverlay
          error={state.error}
          state={state}
          telemetry={telemetry}
          onRetryBoot={handleRetryBoot}
          onRetryQuality={handleRetryQuality}
          onResetFlight={handleResetFlight}
          onOpenSources={() => openSheet('sources')}
        />
      ) : null}

      {state.activeSheet === 'sources' ? <SourcesSheet onClose={closeSheet} focusTarget={sheetTarget} reducedMotion={state.reducedMotionEffective} /> : null}
      {state.activeSheet === 'help' ? <HelpSheet onClose={closeSheet} runtimeAvailable={state.runtimeAvailable} /> : null}
      {state.activeSheet === 'settings' ? <SettingsSheet state={state} dispatch={dispatch} onClose={closeSheet} /> : null}

      <div className="sr-only" data-testid={TEST_IDS.globalLiveRegion} aria-live="polite" aria-atomic="true">{globalMessage}</div>
      <div className="sr-only" data-testid={TEST_IDS.telemetryLiveRegion} aria-live="polite" aria-atomic="true">{telemetryAnnouncement}</div>
    </div>
  );
}
