import type { AppAction, AppState, QualityTier } from '../shared/contracts';

export interface EnvironmentControlsProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
}

function signed(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(0);
}

export function EnvironmentControls({ state, dispatch }: EnvironmentControlsProps) {
  return (
    <section className="env-controls" aria-label="环境与画质控制">
      <div className="section-rulehead">
        <span className="eyebrow">ENVIRONMENT / LIGHT / QUALITY</span>
        <span className="section-rulehead__hint">环境控制</span>
      </div>

      <div className="env-grid">
        <div className="range-field range-field--sun">
          <div className="field-label-row">
            <label htmlFor="sun-slider">太阳高度 <small>SUN ELEV.</small></label>
            <output htmlFor="sun-slider" className="field-value">{state.sunElevationDeg.toFixed(0)}°</output>
          </div>
          <input
            id="sun-slider"
            data-testid="sun-slider"
            aria-label="太阳高度，单位度"
            type="range" min={-4} max={75} step={1}
            value={state.sunElevationDeg}
            onChange={(event) => dispatch({ type: 'SET_SUN_ELEVATION', deg: Number(event.target.value) })}
          />
          <div className="range-endpoints"><span>-4° 暮光</span><span>26° 默认</span><span>75° 正午</span></div>
        </div>

        <div className="env-toggle-row" role="group" aria-label="环境图层开关">
          <button type="button" className="mini-toggle" data-testid="airflow-toggle" aria-pressed={state.envFlags.airflow} onClick={() => dispatch({ type: 'SET_ENV_FLAGS', patch: { airflow: !state.envFlags.airflow } })}>
            <span className="mini-toggle__led" aria-hidden="true" />气流
          </button>
          <button type="button" className="mini-toggle" data-testid="clouds-toggle" aria-pressed={state.envFlags.clouds} onClick={() => dispatch({ type: 'SET_ENV_FLAGS', patch: { clouds: !state.envFlags.clouds } })}>
            <span className="mini-toggle__led" aria-hidden="true" />云层
          </button>
          <button type="button" className="mini-toggle" data-testid="cloud-shadows-toggle" aria-pressed={state.envFlags.cloudShadows} disabled={!state.envFlags.clouds} title={!state.envFlags.clouds ? '需先开启云层' : undefined} onClick={() => dispatch({ type: 'SET_ENV_FLAGS', patch: { cloudShadows: !state.envFlags.cloudShadows } })}>
            <span className="mini-toggle__led" aria-hidden="true" />云影
          </button>
        </div>

        <div className="range-field">
          <div className="field-label-row">
            <label htmlFor="turbulence-slider">湍流强度 <small>TURB.</small></label>
            <output htmlFor="turbulence-slider" className="field-value">{Math.round(state.wind.turbulence * 100)}%</output>
          </div>
          <input
            id="turbulence-slider"
            data-testid="turbulence-slider"
            aria-label="湍流强度百分比"
            type="range" min={0} max={1} step={0.01}
            value={state.wind.turbulence}
            onChange={(event) => dispatch({ type: 'SET_WIND', patch: { turbulence: Number(event.target.value) } })}
          />
        </div>

        <div className="quality-field">
          <label htmlFor="quality-select">画质档位 <small>QUALITY</small></label>
          <select
            id="quality-select"
            data-testid="quality-select"
            value={state.quality}
            onChange={(event) => dispatch({ type: 'SET_QUALITY', quality: event.target.value as QualityTier })}
          >
            <option value="high">高 · HIGH</option>
            <option value="medium">中 · MEDIUM</option>
            <option value="low">低 · LOW</option>
          </select>
          <button type="button" className="mini-toggle mini-toggle--wide" data-testid="adaptive-quality-toggle" aria-pressed={state.adaptiveQuality} onClick={() => dispatch({ type: 'SET_ADAPTIVE_QUALITY', enabled: !state.adaptiveQuality })}>
            <span className="mini-toggle__led" aria-hidden="true" />自适应画质 {state.adaptiveQuality ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="wind-grid">
          <div className="range-field range-field--wind">
            <div className="field-label-row">
              <label htmlFor="wind-east-slider">东风 <small>+E</small></label>
              <output htmlFor="wind-east-slider" className="field-value">{signed(state.wind.prevailingEastMps)}</output>
            </div>
            <input id="wind-east-slider" data-testid="wind-east-slider" aria-label="盛行风东风分量，米每秒" type="range" min={-30} max={30} step={1} value={state.wind.prevailingEastMps} onChange={(event) => dispatch({ type: 'SET_WIND', patch: { prevailingEastMps: Number(event.target.value) } })} />
          </div>
          <div className="range-field range-field--wind">
            <div className="field-label-row">
              <label htmlFor="wind-north-slider">北风 <small>+N</small></label>
              <output htmlFor="wind-north-slider" className="field-value">{signed(state.wind.prevailingNorthMps)}</output>
            </div>
            <input id="wind-north-slider" data-testid="wind-north-slider" aria-label="盛行风北风分量，米每秒" type="range" min={-30} max={30} step={1} value={state.wind.prevailingNorthMps} onChange={(event) => dispatch({ type: 'SET_WIND', patch: { prevailingNorthMps: Number(event.target.value) } })} />
          </div>
        </div>
      </div>
    </section>
  );
}
