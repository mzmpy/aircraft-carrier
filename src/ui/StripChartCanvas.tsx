import { useEffect, useRef } from 'react';
import type { FlightState } from '../shared/contracts';
import { clamp, radToDeg } from '../shared/math';

export type StripThirdChannel = 'mach' | 'altitude';

export interface StripChartCanvasProps {
  samples?: readonly FlightState[];
  paused?: boolean;
  compact?: boolean;
  runtimeAvailable?: boolean;
  thirdChannel?: StripThirdChannel;
  onThirdChannelChange?: (channel: StripThirdChannel) => void;
}

const BASE_CHANNELS = [
  { id: 'g', name: '法向过载', symbol: 'G', unit: 'g', color: '#FFB000', width: 2.4, dash: '', range: '-2 … +8 g' },
  { id: 'aoa', name: '迎角', symbol: 'AoA', unit: '°', color: '#64D2C8', width: 2, dash: '7 4', range: '-5 … +40°' },
] as const;
const THIRD_CHANNELS = {
  mach: { id: 'mach', name: '马赫', symbol: 'M', unit: 'Mach', color: '#EDE7DA', width: 1.5, dash: '', range: '自适应' },
  altitude: { id: 'altitude', name: '高度', symbol: 'ALT', unit: 'm', color: '#EDE7DA', width: 1.5, dash: '', range: '自适应 MSL' },
} as const;

function channelsFor(thirdChannel: StripThirdChannel) {
  return [...BASE_CHANNELS, THIRD_CHANNELS[thirdChannel]] as const;
}

function channelNumber(channelId: string, sample: FlightState): number {
  if (channelId === 'g') return sample.loadFactorG;
  if (channelId === 'aoa') return radToDeg(sample.alphaRad);
  if (channelId === 'altitude') return sample.altitudeMSLM;
  return sample.mach;
}

function channelCurrentValue(channelId: string, sample: FlightState): string {
  if (channelId === 'g') return sample.loadFactorG.toFixed(2);
  if (channelId === 'aoa') return radToDeg(sample.alphaRad).toFixed(1);
  if (channelId === 'altitude') return Math.round(sample.altitudeMSLM).toLocaleString('en-US');
  return sample.mach.toFixed(2);
}

const X_LABELS = ['-60 s', '-45 s', '-30 s', '-15 s', '现在'];

function drawChannels(canvas: HTMLCanvasElement, samples: readonly FlightState[], thirdChannel: StripThirdChannel): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || samples.length === 0) return;
  const cssW = Math.max(320, canvas.clientWidth || 520);
  const cssH = Math.max(72, canvas.clientHeight || 108);
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#0C0F0E';
  ctx.fillRect(0, 0, cssW, cssH);
  const end = samples[samples.length - 1].timeSimS;
  const start = end - 60;
  const visible = samples.filter((s) => s.timeSimS >= start && s.timeSimS <= end + 1e-6);
  const left = 8;
  const right = cssW - 8;
  const top = 4;
  const bottom = cssH - 4;
  const rowH = (bottom - top) / 3;
  // 5 s minor and 15 s major vertical grid; x axis is always simulation time, never wall clock.
  for (let t = start; t <= end + 1e-6; t += 5) {
    const x = left + ((t - start) / 60) * (right - left);
    ctx.strokeStyle = Math.round((t - start) / 15) % 3 === 0 ? 'rgba(184,189,178,0.32)' : 'rgba(100,117,108,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
  }
  for (let i = 1; i < 3; i += 1) {
    const y = top + rowH * i;
    ctx.strokeStyle = 'rgba(51,64,58,0.95)';
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  }
  const minMach = Math.min(...visible.map((s) => s.mach), 0);
  const maxMach = Math.max(...visible.map((s) => s.mach), 0.01);
  const machPad = Math.max(0.02, (maxMach - minMach) * 0.12);
  const minAlt = Math.min(...visible.map((s) => s.altitudeMSLM));
  const maxAlt = Math.max(...visible.map((s) => s.altitudeMSLM));
  const altPad = Math.max(25, (maxAlt - minAlt) * 0.12);
  const third = THIRD_CHANNELS[thirdChannel];
  const channels = [
    { ...BASE_CHANNELS[0], min: -2, max: 8, get: (s: FlightState) => clamp(s.loadFactorG, -2, 8), reference: 1 },
    { ...BASE_CHANNELS[1], min: -5, max: 40, get: (s: FlightState) => clamp(radToDeg(s.alphaRad), -5, 40), reference: 0 },
    thirdChannel === 'altitude'
      ? { ...third, min: Math.max(-100, minAlt - altPad), max: maxAlt + altPad, get: (s: FlightState) => s.altitudeMSLM, reference: null }
      : { ...third, min: Math.max(0, minMach - machPad), max: maxMach + machPad, get: (s: FlightState) => s.mach, reference: null },
  ];
  channels.forEach((channel, index) => {
    const y0 = top + rowH * index + 3;
    const h = rowH - 6;
    const mapY = (value: number): number => y0 + (1 - clamp((value - channel.min) / (channel.max - channel.min), 0, 1)) * h;
    if (channel.reference !== null && channel.reference >= channel.min && channel.reference <= channel.max) {
      const ry = mapY(channel.reference);
      ctx.strokeStyle = 'rgba(237,231,218,0.18)';
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, ry); ctx.lineTo(right, ry); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (visible.length < 2) return;
    ctx.strokeStyle = channel.color;
    ctx.lineWidth = channel.width;
    ctx.setLineDash(channel.dash ? channel.dash.split(' ').map(Number) : []);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.beginPath();
    visible.forEach((sample, sampleIndex) => {
      const x = left + clamp((sample.timeSimS - start) / 60, 0, 1) * (right - left);
      const y = mapY(channel.get(sample));
      if (sampleIndex === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

/**
 * Three-channel strip-chart panel. Without samples it shows a labelled, empty
 * calibration grid (never invented curves). With real samples it draws them on
 * a DPR-aware canvas using a simulation-time 60 s window.
 */
export function StripChartCanvas({ samples, paused = false, compact = false, runtimeAvailable = false, thirdChannel = 'mach', onThirdChannelChange }: StripChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = Boolean(samples && samples.length > 1);
  const channels = channelsFor(thirdChannel);
  const latest = live && samples ? samples[samples.length - 1] : null;
  useEffect(() => {
    if (!live || !samples) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // jsdom has no CanvasRenderingContext2D implementation; browser integration uses it.
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    drawChannels(canvas, samples, thirdChannel);
  }, [samples, live, thirdChannel]);
  return (
    <section className={`strip-chart ${compact ? 'strip-chart--compact' : ''}`} data-testid="strip-charts" aria-label="滚动示波纸带">
      <div className="strip-chart__head">
        <div className="strip-chart__title"><span className="eyebrow">REC 60s / STRIP RECORDER</span><strong>三通道示波纸带</strong></div>
        <div className="strip-channel-switch" role="group" aria-label="第三通道选择">
          <button type="button" data-testid="strip-channel-mach" aria-pressed={thirdChannel === 'mach'} onClick={() => onThirdChannelChange?.('mach')}>Mach</button>
          <button type="button" data-testid="strip-channel-altitude" aria-pressed={thirdChannel === 'altitude'} onClick={() => onThirdChannelChange?.('altitude')}>高度 ALT</button>
        </div>
        <span className={`strip-chart__state ${paused ? 'is-hold' : ''}`}>{paused ? 'HOLD · 已暂停' : live ? 'SIM TIME · -60 s → 现在' : runtimeAvailable ? 'SIM · 等待样本' : 'SHELL PREVIEW · 无样本'}</span>
      </div>

      {live ? (
        <div className="strip-live">
          <div className="strip-live__legend" role="group" aria-label="三通道当前值">
            {channels.map((channel) => (
              <span key={channel.id} className="strip-live__legend-item" data-testid={`strip-legend-${channel.id}`}>
                <i style={{ background: channel.color, height: channel.width }} />
                <span className="strip-live__legend-name">{channel.symbol} {channel.name}</span>
                <strong data-testid={`strip-current-${channel.id}`}>{latest ? channelCurrentValue(channel.id, latest) : '--'}<small> {channel.unit}</small></strong>
              </span>
            ))}
          </div>
          <canvas ref={canvasRef} className="strip-live__canvas" aria-label={`法向过载、迎角与${thirdChannel === 'altitude' ? '高度' : '马赫'}的三轨仿真纸带`} />
        </div>
      ) : (
        <div className="strip-tracks">
          {channels.map((channel) => (
            <div key={channel.id} className={`strip-track strip-track--${channel.id}`}>
              <div className="strip-track__legend">
                <svg width="26" height="8" viewBox="0 0 26 8" aria-hidden="true"><line x1="0" y1="4" x2="26" y2="4" stroke={channel.color} strokeWidth={channel.width} strokeDasharray={channel.dash || undefined} /></svg>
                <strong>{channel.name}</strong><small>{channel.symbol} · {channel.unit}</small>
              </div>
              <div className={`strip-track__grid strip-track__grid--${channel.id}`} aria-hidden="true">
                <span className="strip-track__wait">AWAITING TELEMETRY</span>
              </div>
              <div className="strip-track__value"><strong>--</strong><small>{channel.range}</small></div>
            </div>
          ))}
        </div>
      )}
      <div className="strip-xaxis" aria-hidden="true">
        {X_LABELS.map((label) => <span key={label}>{label}</span>)}
      </div>
    </section>
  );
}
