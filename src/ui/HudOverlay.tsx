import type { EvidenceGrade, EvidenceOverlayMode, FlightState } from '../shared/contracts';
import { EVIDENCE_GRADE_COLORS } from '../shared/contracts';
import { clamp, degToRad, qConj, qRotateVec3, radToDeg } from '../shared/math';

const TAPE_TICKS = Array.from({ length: 11 }, (_, i) => i);
const PITCH_TICKS = [-20, -10, 0, 10, 20];
const LENS_GRADES: Array<[EvidenceGrade, string]> = [['A', '影像'], ['B', '估计'], ['C', '推断'], ['D', '假设'], ['SIM', '设定']];

function signed(value: number, digits = 1): string {
  const text = value.toFixed(digits);
  return value > 0 ? '+' + text : text;
}

export interface HudOverlayProps {
  telemetry: FlightState | null;
  visible: boolean;
  evidenceLens: EvidenceOverlayMode;
  onCloseLens: () => void;
}

/** Range-optical reticle and velocity vector; all moving parts come from real FlightState only. */
export function HudOverlay({ telemetry, visible, evidenceLens, onCloseLens }: HudOverlayProps) {
  let dx = 0;
  let dy = 0;
  let showVector = false;
  if (telemetry) {
    const vAirB = qRotateVec3(qConj(telemetry.orientationWorld), telemetry.velocityAirWorldMps);
    const forward = -vAirB.z;
    if (telemetry.airspeedMps >= 1 && forward > 0.05) {
      dx = clamp((vAirB.x / forward) * 260, -90, 90);
      dy = clamp((-vAirB.y / forward) * 260, -90, 90);
      showVector = true;
    }
  }
  const heading = telemetry ? String(Math.round(radToDeg(telemetry.headingRad)) % 360).padStart(3, '0') : '---';
  const pitchDeg = telemetry ? radToDeg(telemetry.pitchRad) : null;
  const arcOffset = pitchDeg === null ? 0 : clamp(pitchDeg / 30, -1, 1) * 24;

  return (
    <div className="hud-layer" aria-hidden={!visible && evidenceLens !== 'grade' ? true : undefined}>
      {visible ? (
        <div className="hud-optical" aria-hidden="true">
          <div className="heading-tape">
            <span className="heading-tape__label">HDG</span>
            <div className="heading-tape__ticks">
              {TAPE_TICKS.map((tick) => <span key={tick} className={tick === 5 ? 'is-major' : undefined} />)}
            </div>
            <span className="heading-tape__value">{heading}°</span>
          </div>

          <div className="reticle-crosshair">
            <span className="reticle-ring" />
            <span className="reticle-tick reticle-tick--n" />
            <span className="reticle-tick reticle-tick--e" />
            <span className="reticle-tick reticle-tick--s" />
            <span className="reticle-tick reticle-tick--w" />
            <span className="reticle-center" />
            <span className="reticle-corner reticle-corner--nw" />
            <span className="reticle-corner reticle-corner--ne" />
            <span className="reticle-corner reticle-corner--sw" />
            <span className="reticle-corner reticle-corner--se" />
            {showVector ? (
              <span className="velocity-vector" style={{ transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))` }}>
                <span className="velocity-vector__dot" />
                <span className="velocity-vector__wing velocity-vector__wing--left" />
                <span className="velocity-vector__wing velocity-vector__wing--right" />
                <span className="velocity-vector__stem" />
              </span>
            ) : null}
          </div>

          <div className="pitch-ladder">
            <div className="pitch-ladder__arc" />
            {PITCH_TICKS.map((deg) => (
              <span key={deg} className={`pitch-ladder__tick ${deg === 0 ? 'is-zero' : ''}`} style={{ left: `calc(50% + ${deg * 1.75}px)` }}>{deg === 0 ? null : deg}</span>
            ))}
            <span className="pitch-ladder__marker" style={{ left: `calc(50% + ${arcOffset.toFixed(1)}px)` }} />
            <span className="pitch-ladder__label">PITCH SCALE · SIM</span>
          </div>

          <span className="hud-optical__side-note hud-optical__side-note--left">RANGE OPTICAL TRACK</span>
          <span className="hud-optical__side-note hud-optical__side-note--right">NO LIVE TARGET FEED</span>
        </div>
      ) : null}

      {evidenceLens === 'grade' ? (
        <div className="lens-legend" data-sim="true" role="group" aria-label="证据透视图例">
          <div className="lens-legend__title"><span className="eyebrow">EVIDENCE LENS</span><span>证据透视</span></div>
          <div className="lens-legend__items">
            {LENS_GRADES.map(([grade, label]) => (
              <span key={grade} className="lens-legend__item" data-evidence-grade={grade} style={{ color: EVIDENCE_GRADE_COLORS[grade] }}>
                <span aria-hidden="true">{grade === 'SIM' ? '▨' : grade === 'A' ? '●' : grade === 'B' ? '◎' : grade === 'C' ? '◆' : '□'}</span> {grade} {label}
              </span>
            ))}
          </div>
          <button type="button" className="lens-legend__close" onClick={onCloseLens}>关闭透视</button>
        </div>
      ) : null}
    </div>
  );
}
