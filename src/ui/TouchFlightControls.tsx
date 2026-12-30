import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { AppState, FlightRuntimePort } from '../shared/contracts';

export function TouchFlightControls({ state, flight }: { state: AppState; flight: FlightRuntimePort }) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointer = useRef<number | null>(null);
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const [throttle, setThrottle] = useState(50);
  const [airbrake, setAirbrake] = useState(false);
  const [gearDown, setGearDown] = useState(false);
  const [yaw, setYaw] = useState(0);

  const resetStick = (): void => {
    activePointer.current = null;
    setStick({ x: 0, y: 0 });
    flight.setManualInput({ pitch: 0, roll: 0 });
  };

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    setStick({ x: nx, y: ny });
    // Pulling the pad down (screen +y) commands pitch up, matching a centre stick.
    flight.setManualInput({ roll: nx, pitch: ny });
  };

  const setYawButton = (value: number): void => {
    setYaw(value);
    flight.setManualInput({ yaw: value });
  };

  return (
    <div className="touch-controls" aria-label="手动驾驶触控控件">
      <div className="touch-stick-block">
        <span className="touch-label"><span className="eyebrow">STICK / PITCH-ROLL</span><small>拖动操纵 · 松开回中</small></span>
        <div
          ref={padRef}
          className="touch-stick"
          data-testid="touch-stick-pad"
          role="group"
          aria-label="触摸飞行摇杆，拖动控制俯仰与滚转，松开回中"
          onPointerDown={(event) => {
            activePointer.current = event.pointerId;
            if (typeof event.currentTarget.setPointerCapture === 'function') event.currentTarget.setPointerCapture(event.pointerId);
            updateFromPointer(event);
          }}
          onPointerMove={(event) => { if (activePointer.current === event.pointerId) updateFromPointer(event); }}
          onPointerUp={resetStick}
          onPointerCancel={resetStick}
          onPointerLeave={(event) => { if (activePointer.current === event.pointerId) resetStick(); }}
        >
          <span className="touch-stick__cross" aria-hidden="true" />
          <span className="touch-stick__cap" style={{ transform: `translate(${(stick.x * 24).toFixed(1)}px, ${(stick.y * 24).toFixed(1)}px)` }} aria-hidden="true" />
          <span className="touch-stick__hint" aria-hidden="true">拖动摇杆</span>
        </div>
      </div>

      <div className="touch-side-block">
        <label htmlFor="touch-throttle-slider" className="touch-label"><span className="eyebrow">THROTTLE</span><output htmlFor="touch-throttle-slider">{throttle}%</output></label>
        <input
          id="touch-throttle-slider"
          data-testid="touch-throttle-slider"
          aria-label="触摸油门，百分比"
          type="range" min={0} max={100} step={1} value={throttle}
          onChange={(event) => { const value = Number(event.target.value); setThrottle(value); flight.setManualInput({ throttle: value / 100 }); }}
        />
        <div className="touch-button-row">
          <button type="button" aria-pressed={yaw === -1} aria-label="左偏航（按住）" onPointerDown={() => setYawButton(-1)} onPointerUp={() => setYawButton(0)} onPointerLeave={() => { if (yaw === -1) setYawButton(0); }}>◀ 偏航</button>
          <button type="button" aria-pressed={yaw === 1} aria-label="右偏航（按住）" onPointerDown={() => setYawButton(1)} onPointerUp={() => setYawButton(0)} onPointerLeave={() => { if (yaw === 1) setYawButton(0); }}>偏航 ▶</button>
          <button type="button" aria-pressed={airbrake} onClick={() => { const next = !airbrake; setAirbrake(next); flight.setManualInput({ airbrake: next ? 1 : 0 }); }}>减速板</button>
          <button type="button" aria-pressed={gearDown} onClick={() => { const next = !gearDown; setGearDown(next); flight.setManualInput({ gearDown: next }); }}>起落架</button>
        </div>
      </div>
    </div>
  );
}
