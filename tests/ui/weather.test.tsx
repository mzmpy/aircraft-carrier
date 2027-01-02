// @vitest-environment jsdom
import './setup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppShell } from '../../src/ui/AppShell';
import { createAppStore, appReducer } from '../../src/app/store';
import { createInitialAppState } from '../../src/app/store';
import { createShellHarness } from './fixtures';
import { WEATHER_IDS, WEATHER_PRESETS } from '../../src/shared/weather';

const ORIGINAL_WIDTH = window.innerWidth;
function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function mount() {
  setWidth(1440);
  const h = createShellHarness();
  const view = render(<AppShell controller={h.controller} flight={h.flight} scene={h.scene} />);
  return { ...h, ...view };
}

beforeEach(() => setWidth(1440));
afterEach(() => { cleanup(); setWidth(ORIGINAL_WIDTH); });

describe('weather system UI', () => {
  it('exposes every weather preset as a pressed-state control with the current readout', () => {
    mount();
    expect(screen.getByTestId('weather-system')).toBeInTheDocument();
    const group = screen.getByRole('group', { name: '天气选择' });
    expect(group).toBeInTheDocument();
    for (const id of WEATHER_IDS) {
      const preset = WEATHER_PRESETS[id];
      const button = screen.getByTestId(`weather-${id}`);
      expect(button).toHaveAccessibleName(`${preset.labelZh} ${preset.labelEn}`);
      expect(button).toHaveAttribute('aria-pressed', id === 'partly-cloudy' ? 'true' : 'false');
    }
    expect(screen.getByTestId('weather-active-label')).toHaveTextContent('多云');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('PARTLY CLOUDY');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('28 km');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('55%');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('无降水');
  });

  it('clicking a weather tile updates state, readout and the sim wind preset', () => {
    const { store, flight } = mount();
    flight.clearCalls();
    fireEvent.click(screen.getByTestId('weather-rain'));
    expect(store.getState().weather).toBe('rain');
    expect(screen.getByTestId('weather-rain')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('weather-partly-cloudy')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('weather-active-label')).toHaveTextContent('降雨');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('STEADY RAIN');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('6 km');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('96%');
    expect(screen.getByTestId('weather-readout')).toHaveTextContent('中雨');
    expect(store.getState().wind).toMatchObject({ prevailingEastMps: 12, prevailingNorthMps: 7, turbulence: 0.35 });
    expect(flight.calls.filter((c) => c.method === 'setWindConfig')).toHaveLength(1);
    expect(flight.calls[0].args[0]).toMatchObject({ prevailingEastMps: 12, prevailingNorthMps: 7, turbulence: 0.35 });
    // The turbulence slider reflects the preset wind value immediately.
    expect(screen.getByTestId('turbulence-slider')).toHaveValue('0.35');
  });

  it('can switch through storm, snow, fog and clear presets without losing state consistency', () => {
    const { store } = mount();
    for (const id of ['storm', 'snow', 'fog', 'overcast', 'clear', 'partly-cloudy'] as const) {
      fireEvent.click(screen.getByTestId(`weather-${id}`));
      const preset = WEATHER_PRESETS[id];
      expect(store.getState().weather).toBe(id);
      expect(screen.getByTestId('weather-active-label')).toHaveTextContent(preset.labelZh);
      expect(screen.getByTestId(`weather-${id}`)).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('weather-readout')).toHaveTextContent(preset.precipLabelZh);
    }
    expect(store.getState().weather).toBe('partly-cloudy');
  });

  it('reducer validates ids and updates only the weather wind envelope', () => {
    const initial = createInitialAppState({ weather: 'rain', wind: { enabled: true, prevailingEastMps: 4, prevailingNorthMps: 5, turbulence: 0.5, altitudeGainPer10km: 0.7, seed: 42 } });
    expect(initial.weather).toBe('rain');
    // Selecting the active weather is a no-op.
    expect(appReducer(initial, { type: 'SET_WEATHER', weather: 'rain' })).toBe(initial);
    // Unknown ids are ignored defensively.
    expect(appReducer(initial, { type: 'SET_WEATHER', weather: 'hail' as never })).toBe(initial);
    const next = appReducer(initial, { type: 'SET_WEATHER', weather: 'snow' });
    expect(next.weather).toBe('snow');
    expect(next.wind).toEqual({ enabled: true, prevailingEastMps: 6, prevailingNorthMps: 4, turbulence: 0.22, altitudeGainPer10km: 0.7, seed: 42 });
    expect(next.wind).not.toBe(initial.wind);
  });

  it('defaults to partly-cloudy in a fresh store', () => {
    const store = createAppStore();
    expect(store.getState().weather).toBe('partly-cloudy');
  });
});
