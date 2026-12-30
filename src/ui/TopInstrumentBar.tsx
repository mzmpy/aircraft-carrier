import type { AppAction, AppState, ExperienceMode, FlightState, SheetId } from '../shared/contracts';
import { GlossaryControl } from './GlossaryControl';

const DISCLAIMER_TITLE = 'J-36 为媒体惯称的非官方称谓，未获官方确认；本模型为公开影像的 P2 构型非官方重建。';
const MODES: Array<[ExperienceMode, string, string]> = [
  ['attract', '演出', 'ATTRACT'],
  ['maneuver', '机动', 'M-LAB'],
  ['manual', '手动', 'MANUAL'],
  ['inspect', '检视', 'INSPECT'],
];

export interface TopInstrumentBarProps {
  state: AppState;
  telemetry: FlightState | null;
  dispatch: (action: AppAction) => void;
  onOpenSheet: (sheet: Exclude<SheetId, 'none'>) => void;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
}

function clockText(timeSimS: number | null): string {
  if (timeSimS === null || !Number.isFinite(timeSimS)) return 'T+---.- s';
  const seconds = Math.max(0, timeSimS).toFixed(1).padStart(5, '0');
  return `T+${seconds} s`;
}

function PauseIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 3 L13 8 L4 13 Z" fill="currentColor" /></svg>
  ) : (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><rect x="4" y="3" width="3" height="10" fill="currentColor" /><rect x="9" y="3" width="3" height="10" fill="currentColor" /></svg>
  );
}

/** Direct header grid children: brand, mode buttons, SIM stamp, status controls. */
export function TopInstrumentBar({ state, telemetry, dispatch, onOpenSheet, menuOpen, setMenuOpen }: TopInstrumentBarProps) {
  const closeMenu = (): void => setMenuOpen(false);
  return (
    <>
      <div className="brand" title={DISCLAIMER_TITLE} aria-label="RANGE-02，J-36 非官方称谓，P2 非官方重建">
        <span className="brand-mark" aria-hidden="true">R2</span>
        <div className="brand-text">
          <span className="brand-kicker">RANGE-02 <i>/</i> FLIGHT TEST RECORDER</span>
          <span className="brand-title-row">
            <span className="brand-title">J-36</span>
            <span className="unofficial-badge" data-testid="unofficial-badge">非官方</span>
          </span>
        </div>
      </div>

      <div className="mode-group" id="flight-controls" role="group" aria-label="体验模式" tabIndex={-1}>
        {MODES.map(([mode, zh, code]) => (
          <button
            key={mode}
            type="button"
            className="mode-button"
            data-testid={`mode-${mode}`}
            aria-pressed={state.mode === mode}
            onClick={() => { setMenuOpen(false); dispatch({ type: 'SET_MODE', mode }); }}
          >
            <span className="mode-button__zh">{zh}</span>
            <small className="mode-button__code">{code}</small>
          </button>
        ))}
      </div>

      <div className="sim-badge" data-testid="sim-telemetry-badge" data-sim="true" title="SIM 遥测 · 仿真输出（非实机测量）；此标识不可隐藏">
        <span className="sim-badge__mark" aria-hidden="true">▨</span>
        <span>SIM 遥测</span>
      </div>

      <div className="status-controls">
        <button
          type="button"
          className="pause-button"
          data-testid="pause-toggle"
          aria-pressed={state.paused}
          aria-label={state.paused ? '继续飞行' : '暂停飞行'}
          onClick={() => dispatch({ type: 'SET_PAUSED', paused: !state.paused })}
        >
          <PauseIcon paused={state.paused} />
          <span className="pause-button__label">{state.paused ? '继续' : '暂停'}</span>
        </button>

        <button
          type="button"
          className="tablet-source-button"
          data-testid="tablet-sources-open"
          aria-label="来源与说明"
          title="来源与说明"
          onClick={() => { closeMenu(); onOpenSheet('sources'); }}
        >§</button>

        <div className="status-extra" id="status-extra-menu" data-open={menuOpen ? 'true' : 'false'}>
          <GlossaryControl />
          <label className="sr-only" htmlFor="time-scale-select">仿真时间倍率</label>
          <select
            id="time-scale-select"
            data-testid="time-scale-select"
            className="time-scale-select"
            value={String(state.timeScale)}
            onChange={(event) => dispatch({ type: 'SET_TIME_SCALE', timeScale: Number(event.target.value) as AppState['timeScale'] })}
          >
            <option value="0.25">0.25×</option>
            <option value="0.5">0.5×</option>
            <option value="1">1×</option>
            <option value="2">2×</option>
          </select>

          <span className="sim-clock" data-testid="sim-clock" aria-label={state.paused ? '仿真时钟，已暂停' : '仿真时钟'}>
            <span>{clockText(telemetry ? telemetry.timeSimS : null)}</span>
            {state.paused ? <small>HOLD</small> : null}
          </span>

          <button type="button" className="header-text-button" data-testid="sources-open" onClick={() => { closeMenu(); onOpenSheet('sources'); }}>来源</button>
          <button type="button" className="header-text-button" data-testid="help-open" onClick={() => { closeMenu(); onOpenSheet('help'); }}>帮助</button>
          <button type="button" className="header-text-button" data-testid="settings-open" onClick={() => { closeMenu(); onOpenSheet('settings'); }}>设置</button>
        </div>

        <button
          type="button"
          className="menu-button"
          data-testid="mobile-menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="status-extra-menu"
          aria-label={menuOpen ? '关闭状态与资料菜单' : '打开状态与资料菜单'}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false"><path d="M2 4 H16 M2 9 H16 M2 14 H16" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
      </div>
    </>
  );
}
