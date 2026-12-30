import type { AppAction, AppState, FlightState, ManeuverRunState } from '../shared/contracts';
import { DEFAULT_AIRCRAFT_CONFIG } from '../shared/contracts';
import { clamp, radToDeg } from '../shared/math';
import { EnvironmentControls } from './EnvironmentControls';

export interface TelemetryBayProps {
  state: AppState;
  telemetry: FlightState | null;
  run: ManeuverRunState | null;
  dispatch: (action: AppAction) => void;
}

function fmt(value: number | null, digits = 1): string {
  return value !== null && Number.isFinite(value) ? value.toFixed(digits) : '--';
}

function signed(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return '--';
  return (value > 0 ? '+' : '') + value.toFixed(digits);
}

function intString(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '--';
  return Math.round(value).toLocaleString('en-US');
}

function gearLabel(position: number | null): string {
  if (position === null || !Number.isFinite(position)) return '--';
  if (position <= 0.01) return '收起';
  if (position >= 0.99) return '放下锁定';
  return '收放中 ' + Math.round(position * 100) + '%';
}

function MeterTrack({ value, min, max, limit }: { value: number | null; min: number; max: number; limit: number | null }) {
  const pos = value === null ? null : clamp((value - min) / (max - min), 0, 1) * 100;
  const lim = limit === null ? null : clamp((limit - min) / (max - min), 0, 1) * 100;
  return (
    <div className="meter-track" aria-hidden="true">
      {lim !== null ? <span className="meter-track__limit" style={{ left: `${lim}%` }} /> : null}
      {pos !== null ? <span className="meter-track__marker" style={{ left: `${pos}%` }} /> : null}
    </div>
  );
}

function BayHead({ state }: { state: AppState }) {
  return (
    <div className="bay-head">
      <div className="bay-head__title">
        <p className="eyebrow">TELEMETRY BAY / 02 · SIM OUTPUT</p>
        <h2>SIM 遥测 · 仿真输出<span>（非实机测量）</span></h2>
      </div>
      <div className="bay-head__stamps">
        <span className="hatch-chip hatch-chip--amber" aria-hidden="true">▨ SIM</span>
        {!state.runtimeAvailable ? (
          <span className="preview-stamp" data-testid="shell-preview-badge">SHELL PREVIEW · 物理未接入</span>
        ) : null}
      </div>
    </div>
  );
}

/** Core numeric bay. Every non-preview value comes from the throttled FlightState snapshot. */
export function TelemetryCore({ state, telemetry }: TelemetryBayProps) {
  const live = telemetry !== null;
  const alphaDeg = telemetry ? radToDeg(telemetry.alphaRad) : null;
  const betaDeg = telemetry ? radToDeg(telemetry.betaRad) : null;
  const pitchDeg = telemetry ? radToDeg(telemetry.pitchRad) : null;
  const rollDeg = telemetry ? radToDeg(telemetry.rollRad) : null;
  const headingDeg = telemetry ? ((radToDeg(telemetry.headingRad) % 360) + 360) % 360 : null;
  const thrustPercent = telemetry ? Math.round(clamp(telemetry.throttle01, 0, 1) * 20) : 0;
  const sbrKeys = ['sbr-l-up', 'sbr-l-lo', 'sbr-r-up', 'sbr-r-lo'] as const;
  const airbrakeDeg = telemetry ? sbrKeys.reduce((sum, key) => sum + telemetry.actuators.surfacesDeg[key], 0) / 4 : null;
  const fuelCapacity = DEFAULT_AIRCRAFT_CONFIG.mass.fuelCapacityKg;
  const fuelPercent = telemetry ? clamp(telemetry.fuelKg / fuelCapacity, 0, 1) * 100 : 0;
  const gearPos = telemetry ? telemetry.actuators.gearPosition : null;
  const tvcPitch = telemetry ? telemetry.actuators.tvcPitchDeg : null;
  const tvcYaw = telemetry ? telemetry.actuators.tvcYawDeg : null;
  const tvcText = telemetry
    ? `俯 ${signed(tvcPitch)}° / 偏 ${signed(tvcYaw)}°`
    : '俯 -- / 偏 --';
  const abActive = telemetry !== null && telemetry.afterburner01 > 0.05;

  return (
    <>
      <BayHead state={state} />
      <div className="telemetry-live" aria-live="off" aria-label="实时遥测读数；预览态显示占位符">
        <section className="hud-primary" aria-label="主能量与空速">
          <div className="mach-block">
            <div className="readout-label"><span>马赫</span><span className="code">MACH</span><span className="readout-label__index">01</span></div>
            <div className="mach-row">
              <span className="mach-value" data-testid="hud-mach">{fmt(telemetry ? telemetry.mach : null, 2)}</span>
              <span className="mach-unit">M</span>
            </div>
            <div className="primary-sub">
              <span>真空速 <small>TAS</small></span>
              <strong><span data-testid="hud-tas">{fmt(telemetry ? telemetry.airspeedMps : null, 1)}</span><em>m/s</em></strong>
            </div>
          </div>
          <dl className="primary-list">
            <div>
              <dt>海拔 <small>ALT MSL</small></dt>
              <dd><span data-testid="hud-altitude">{intString(telemetry ? telemetry.altitudeMSLM : null)}</span><em>m</em></dd>
            </div>
            <div>
              <dt>离地 <small>AGL</small></dt>
              <dd><span data-testid="hud-agl">{intString(telemetry ? telemetry.aglM : null)}</span><em>m</em></dd>
            </div>
            <div>
              <dt>垂速 <small>V/S</small></dt>
              <dd><span data-testid="hud-vspeed">{signed(telemetry ? telemetry.verticalSpeedMps : null, 1)}</span><em>m/s</em></dd>
            </div>
          </dl>
        </section>

        <section className="aero-grid" aria-label="气动姿态">
          <div className="aero-cell">
            <div className="readout-label"><span>迎角 <small>AOA</small></span><span className="limit-caption">限(SIM)</span></div>
            <div className="aero-value"><span data-testid="hud-alpha">{fmt(alphaDeg, 1)}</span><em>°</em></div>
            <MeterTrack value={alphaDeg} min={-5} max={40} limit={22} />
          </div>
          <div className="aero-cell">
            <div className="readout-label"><span>侧滑 <small>BETA</small></span><span className="limit-caption">限(SIM)</span></div>
            <div className="aero-value"><span data-testid="hud-beta">{signed(betaDeg, 1)}</span><em>°</em></div>
            <MeterTrack value={betaDeg} min={-20} max={20} limit={15} />
          </div>
          <div className="aero-cell">
            <div className="readout-label"><span>过载 <small>n_z</small></span><span className="limit-caption">限(SIM)</span></div>
            <div className="aero-value"><span data-testid="hud-g">{fmt(telemetry ? telemetry.loadFactorG : null, 2)}</span><em>g</em></div>
            <MeterTrack value={telemetry ? telemetry.loadFactorG : null} min={-2} max={8} limit={6.5} />
          </div>
          <div className="aero-cell aero-cell--attitude">
            <div className="readout-label"><span>姿态 <small>ATTITUDE</small></span><span className="limit-caption">deg</span></div>
            <div className="attitude-value"><span data-testid="hud-attitude">P {signed(pitchDeg, 0)}° · R {signed(rollDeg, 0)}°</span></div>
            <div className="heading-readout">航向 <strong><span data-testid="hud-heading">{headingDeg === null ? '---' : String(Math.round(headingDeg) % 360).padStart(3, '0')}</span>°</strong></div>
          </div>
        </section>

        <section className="propulsion" aria-label="推进、矢量与作动面">
          <div className="section-rulehead"><span className="eyebrow">PROPULSION / VECTOR / SURFACES</span><span className="section-rulehead__hint">推进与作动</span></div>
          <div className="propulsion-top">
            <div className="tvc-block">
              <div className="readout-label"><span>2D TVC 矢量</span><span className="code">L · C · R</span></div>
              <div className="tvc-row">
                <div className="tvc-diagram" aria-hidden="true">
                  {['L', 'C', 'R'].map((label) => (
                    <span key={label} className="tvc-nozzle"><i>{label}</i><b /></span>
                  ))}
                </div>
                <div className="tvc-values">
                  <span data-testid="hud-tvc">{tvcText}</span>
                  <small>作动假设 ±15° / ±10° · SIM</small>
                </div>
              </div>
            </div>
            <div className="throttle-block">
              <div className="readout-label"><span>油门 <small>THROTTLE</small></span><span className="limit-caption">{telemetry ? Math.round(clamp(telemetry.throttle01, 0, 1) * 100) + '%' : '--'}</span></div>
              <div className="throttle-segments" aria-hidden="true">
                {Array.from({ length: 20 }, (_, index) => (
                  <span key={index} className={index < thrustPercent ? 'is-filled' : undefined} data-gate={index === 16 ? 'true' : undefined} />
                ))}
                <span className="throttle-gate" />
              </div>
              <div className="throttle-legend"><span>0</span><span>MIL 85%</span><span>100%</span></div>
              <div className="throttle-notes">
                <span className={abActive ? 'ab-flag is-on' : 'ab-flag'}>{abActive ? '加力 ON' : '加力 --'}</span>
                <small>需军推位 ≥85%</small>
              </div>
            </div>
          </div>
          <div className="propulsion-bottom">
            <div className="gauge-cell">
              <div className="readout-label"><span>起落架 <small>GEAR</small></span></div>
              <strong className="gauge-text" data-testid="hud-gear">{gearLabel(gearPos)}</strong>
            </div>
            <div className="gauge-cell">
              <div className="readout-label"><span>减速板 <small>MEAN · SBR</small></span></div>
              <strong className="gauge-text"><span data-testid="hud-airbrake">{fmt(airbrakeDeg, 1)}</span><em>°</em></strong>
            </div>
            <div className="gauge-cell gauge-cell--fuel">
              <div className="readout-label"><span>燃油 <small>FUEL</small></span><span className="limit-caption">SIM 容量</span></div>
              <strong className="gauge-text"><span data-testid="hud-fuel">{intString(telemetry ? telemetry.fuelKg : null)}</span><em>kg</em></strong>
              <div className="fuel-bar" aria-hidden="true"><span style={{ width: `${fuelPercent}%` }} /></div>
              <div className="fuel-caption"><span>/ {fuelCapacity.toLocaleString('en-US')} kg</span><span>SIM CAP</span></div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

/** Desktop continuous instrument bay: core + inline environment controls. */
export function TelemetryBay(props: TelemetryBayProps) {
  return (
    <>
      <TelemetryCore {...props} />
      <EnvironmentControls state={props.state} dispatch={props.dispatch} />
    </>
  );
}
