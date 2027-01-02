import type { AppAction, AppState, QualityTier } from '../shared/contracts';
import { WEATHER_IDS, weatherPreset, type WeatherId } from '../shared/weather';

export interface EnvironmentControlsProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
}

function signed(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(0);
}

function WeatherGlyph({ id }: { id: WeatherId }) {
  const common = {
    viewBox: '0 0 28 24', width: 26, height: 22, className: 'weather-icon',
    'aria-hidden': true, focusable: 'false' as const,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  };
  switch (id) {
    case 'clear':
      return (
        <svg {...common}>
          <circle cx="14" cy="12" r="4.6" />
          <path d="M14 2.6v2.4M14 19v2.4M4.6 12h2.4M21 12h2.4M7.4 5.4l1.7 1.7M18.9 16.9l1.7 1.7M20.6 5.4l-1.7 1.7M9.1 16.9l-1.7 1.7" />
        </svg>
      );
    case 'partly-cloudy':
      return (
        <svg {...common}>
          <circle cx="10.5" cy="9.5" r="3.4" />
          <path d="M10.5 3.2v1.8M4.6 9.5H6.4M6.3 5.3l1.3 1.3M14.7 5.3l-1.3 1.3" />
          <path d="M9.5 19.5h10.2a3.2 3.2 0 0 0 .4-6.4 5 5 0 0 0-9.5-1.1 4 4 0 0 0-1.1 7.5Z" />
        </svg>
      );
    case 'overcast':
      return (
        <svg {...common}>
          <path d="M7.5 12.5h9.4a2.9 2.9 0 0 0 .5-5.8 4.5 4.5 0 0 0-8.6-1 3.6 3.6 0 0 0-1.3 6.8Z" />
          <path d="M10.5 20h10a3.1 3.1 0 0 0 .4-6.2 4.8 4.8 0 0 0-9.1-1.1 3.9 3.9 0 0 0-1.3 7.3Z" />
        </svg>
      );
    case 'fog':
      return (
        <svg {...common}>
          <path d="M8 11.5h11a3 3 0 0 0 .4-6 4.8 4.8 0 0 0-9.1-1 3.8 3.8 0 0 0-2.3 7Z" />
          <path d="M5.5 15.4h17M8 18.6h12M10.5 21.8h9" />
        </svg>
      );
    case 'rain':
      return (
        <svg {...common}>
          <path d="M8 12.4h11.4a3.1 3.1 0 0 0 .4-6.2 5 5 0 0 0-9.5-1 4 4 0 0 0-2.3 7.2Z" />
          <path d="M9.4 15.8l-1.4 3.5M14.3 15.8l-1.4 3.5M19.2 15.8l-1.4 3.5" />
        </svg>
      );
    case 'snow':
      return (
        <svg {...common}>
          <path d="M8 11.6h11.4a3.1 3.1 0 0 0 .4-6.2 5 5 0 0 0-9.5-1 4 4 0 0 0-2.3 7.2Z" />
          <path d="M8.5 16.3v4M6.8 17.4l3.4 1.8M10.2 17.4l-3.4 1.8M15 16.3v4M13.3 17.4l3.4 1.8M16.7 17.4l-3.4 1.8M21 16.3v4M19.3 17.4l3.4 1.8M22.7 17.4l-3.4 1.8" />
        </svg>
      );
    case 'storm':
      return (
        <svg {...common}>
          <path d="M7 11.7h11.6a3.1 3.1 0 0 0 .4-6.2 5.1 5.1 0 0 0-9.7-1 4.1 4.1 0 0 0-2.3 7.2Z" />
          <path d="M14.7 13.2l-2.6 4h4l-2.6 5" stroke="currentColor" fill="none" />
          <path d="M8.6 14.8l-1 2.2M21 14.2l-.9 2.1" />
        </svg>
      );
  }
}

function visibilityLabel(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
}

export function EnvironmentControls({ state, dispatch }: EnvironmentControlsProps) {
  const preset = weatherPreset(state.weather);
  const nominalWindMps = Math.round(Math.hypot(preset.wind.eastMps, preset.wind.northMps));
  return (
    <section className="env-controls" aria-label="环境与画质控制">
      <div className="section-rulehead">
        <span className="eyebrow">ENVIRONMENT / WEATHER / QUALITY</span>
        <span className="section-rulehead__hint">环境控制</span>
      </div>

      <div className="weather-control" data-testid="weather-system">
        <div className="weather-head">
          <span className="weather-head__title">天气系统 <small>WEATHER</small></span>
          <span className="weather-head__hint">联动天空、降水与风场</span>
        </div>
        <div className="weather-grid" role="group" aria-label="天气选择" data-testid="weather-group">
          {WEATHER_IDS.map((id) => {
            const item = weatherPreset(id);
            const active = state.weather === id;
            return (
              <button
                key={id}
                type="button"
                className="weather-chip"
                data-testid={`weather-${id}`}
                data-weather={id}
                aria-pressed={active}
                aria-label={`${item.labelZh} ${item.labelEn}`}
                title={`${item.labelZh} · ${item.summaryZh}`}
                onClick={() => dispatch({ type: 'SET_WEATHER', weather: id })}
              >
                <WeatherGlyph id={id} />
                <span className="weather-chip__text">
                  <span className="weather-chip__zh">{item.labelZh}</span>
                  <small className="weather-chip__en">{item.shortEn}</small>
                </span>
              </button>
            );
          })}
        </div>
        <div className="weather-readout" data-testid="weather-readout" aria-live="polite">
          <div className="weather-readout__head">
            <span className="weather-glyph-wrap"><WeatherGlyph id={preset.id} /></span>
            <strong className="weather-readout__name" data-testid="weather-active-label">{preset.labelZh}</strong>
            <span className="weather-readout__en">{preset.labelEn}</span>
            <span className="weather-readout__code">{preset.shortEn}</span>
          </div>
          <p className="weather-readout__summary">{preset.summaryZh}</p>
          <dl className="weather-metrics">
            <div><dt>能见度</dt><dd data-testid="weather-visibility">{visibilityLabel(preset.visibilityKm)}</dd></div>
            <div><dt>云量</dt><dd>{preset.cloudCoverPct}%</dd></div>
            <div><dt>风 / 湍流</dt><dd>{nominalWindMps} m/s · {Math.round(preset.wind.turbulence * 100)}%</dd></div>
            <div><dt>现象</dt><dd>{preset.precipLabelZh}</dd></div>
          </dl>
        </div>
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
