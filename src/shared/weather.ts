// src/shared/weather.ts
// Shared weather catalogue and deterministic pure helpers. Both the simulator/app state and the
// environment renderer consume the same presets so what the HUD reports matches what is rendered.
import { hashInt2 } from './prng';

export type WeatherId = 'clear' | 'partly-cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'storm';
export type PrecipitationKind = 'none' | 'rain' | 'snow';

export const WEATHER_IDS: readonly WeatherId[] = [
  'clear', 'partly-cloudy', 'overcast', 'fog', 'rain', 'snow', 'storm',
];

export interface WeatherWindPreset {
  eastMps: number;
  northMps: number;
  turbulence: number;
}

export interface WeatherSkyPreset {
  zenithDayHex: string;
  horizonDayHex: string;
  zenithNightHex: string;
  horizonNightHex: string;
  cloudFogDayHex: string;
  cloudFogNightHex: string;
  /** 0 keeps the clear-sky palette, 1 fully replaces it with this preset's overcast palette. */
  blend: number;
  sunTintHex: string;
  sunTintBlend: number;
  sunIntensity: number;
  hemiIntensity: number;
  hazeMultiplier: number;
  starMultiplier: number;
  sunDisk: number;
}

export interface WeatherCloudPreset {
  coverage: readonly [number, number, number];
  /** Cluster radius multiplier: > 1 closes gaps for overcast decks. */
  width: number;
  density: number;
  thickness: number;
  darkness: number;
  opacity: number;
  speciesBias: number;
}

export interface WeatherPrecipitationPreset {
  type: PrecipitationKind;
  intensity: number;
}

export interface WeatherPreset {
  id: WeatherId;
  labelZh: string;
  labelEn: string;
  shortEn: string;
  summaryZh: string;
  visibilityKm: number;
  cloudCoverPct: number;
  precipLabelZh: string;
  wind: WeatherWindPreset;
  sky: WeatherSkyPreset;
  clouds: WeatherCloudPreset;
  precipitation: WeatherPrecipitationPreset;
  lightning: number;
  snowCover: number;
}

const NEUTRAL_SKY: WeatherSkyPreset = {
  zenithDayHex: '#2A5F9E',
  horizonDayHex: '#B9D3E8',
  zenithNightHex: '#050912',
  horizonNightHex: '#0E1726',
  cloudFogDayHex: '#E2E6EA',
  cloudFogNightHex: '#141A26',
  blend: 0,
  sunTintHex: '#FFF7EC',
  sunTintBlend: 0,
  sunIntensity: 1,
  hemiIntensity: 1,
  hazeMultiplier: 1,
  starMultiplier: 1,
  sunDisk: 1,
};

const NEUTRAL_CLOUDS: WeatherCloudPreset = {
  coverage: [1, 1, 1],
  width: 1,
  density: 1,
  thickness: 1,
  darkness: 0,
  opacity: 1,
  speciesBias: 0,
};

export const WEATHER_PRESETS: Readonly<Record<WeatherId, WeatherPreset>> = {
  clear: {
    id: 'clear',
    labelZh: '晴朗',
    labelEn: 'CLEAR SKIES',
    shortEn: 'CLR',
    summaryZh: '高能见度，云量稀少，光照充足；适合目视观察与基础机动。',
    visibilityKm: 60,
    cloudCoverPct: 8,
    precipLabelZh: '无降水',
    wind: { eastMps: 3, northMps: 2, turbulence: 0.05 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#1D5896',
      horizonDayHex: '#BCDAF1',
      blend: 0.55,
      sunTintHex: '#FFF6E6',
      sunTintBlend: 0.25,
      sunIntensity: 1.08,
      hemiIntensity: 1.04,
      hazeMultiplier: 0.62,
      starMultiplier: 1.12,
      sunDisk: 1,
    },
    clouds: {
      ...NEUTRAL_CLOUDS,
      coverage: [0.12, 0.08, 0.2],
      density: 0.86,
      thickness: 0.9,
      opacity: 0.96,
      speciesBias: -0.16,
    },
    precipitation: { type: 'none', intensity: 0 },
    lightning: 0,
    snowCover: 0,
  },
  'partly-cloudy': {
    id: 'partly-cloudy',
    labelZh: '多云',
    labelEn: 'PARTLY CLOUDY',
    shortEn: 'CLD',
    summaryZh: '高积云与卷云交错，默认训练气象条件；风场与能见度适中。',
    visibilityKm: 28,
    cloudCoverPct: 55,
    precipLabelZh: '无降水',
    wind: { eastMps: 10, northMps: 6, turbulence: 0.15 },
    sky: { ...NEUTRAL_SKY },
    clouds: { ...NEUTRAL_CLOUDS },
    precipitation: { type: 'none', intensity: 0 },
    lightning: 0,
    snowCover: 0,
  },
  overcast: {
    id: 'overcast',
    labelZh: '阴天',
    labelEn: 'OVERCAST',
    shortEn: 'OVC',
    summaryZh: '厚密层云覆盖天空，日光柔和弥散，能见度下降。',
    visibilityKm: 12,
    cloudCoverPct: 95,
    precipLabelZh: '无降水',
    wind: { eastMps: 8, northMps: 5, turbulence: 0.25 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#586673',
      horizonDayHex: '#A9B4BE',
      zenithNightHex: '#0B111A',
      horizonNightHex: '#1D2733',
      cloudFogDayHex: '#B9C2CB',
      cloudFogNightHex: '#1B232D',
      blend: 0.92,
      sunTintHex: '#D9E0E8',
      sunTintBlend: 0.65,
      sunIntensity: 0.62,
      hemiIntensity: 1.0,
      hazeMultiplier: 1.8,
      starMultiplier: 0.18,
      sunDisk: 0.22,
    },
    clouds: {
      coverage: [2.0, 2.15, 1.7],
      width: 1.32,
      density: 1.15,
      thickness: 1.2,
      darkness: 0.6,
      opacity: 1.04,
      speciesBias: 0.04,
    },
    precipitation: { type: 'none', intensity: 0 },
    lightning: 0,
    snowCover: 0,
  },
  fog: {
    id: 'fog',
    labelZh: '雾',
    labelEn: 'DENSE FOG',
    shortEn: 'FG',
    summaryZh: '低能见度雾气笼罩，光线灰白漫射；目视参照显著缩短。',
    visibilityKm: 0.6,
    cloudCoverPct: 78,
    precipLabelZh: '无降水',
    wind: { eastMps: 1.5, northMps: 0.5, turbulence: 0.04 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#8E9AA4',
      horizonDayHex: '#CBD2D7',
      zenithNightHex: '#10161E',
      horizonNightHex: '#29333E',
      cloudFogDayHex: '#D0D6DA',
      cloudFogNightHex: '#313B46',
      blend: 0.95,
      sunTintHex: '#E1E6EA',
      sunTintBlend: 0.6,
      sunIntensity: 0.46,
      hemiIntensity: 1.04,
      hazeMultiplier: 16,
      starMultiplier: 0.05,
      sunDisk: 0.05,
    },
    clouds: {
      coverage: [1.35, 1.1, 0.9],
      width: 1.16,
      density: 1.0,
      thickness: 1.1,
      darkness: 0.38,
      opacity: 1.0,
      speciesBias: -0.04,
    },
    precipitation: { type: 'none', intensity: 0 },
    lightning: 0,
    snowCover: 0,
  },
  rain: {
    id: 'rain',
    labelZh: '降雨',
    labelEn: 'STEADY RAIN',
    shortEn: 'RAIN',
    summaryZh: '持续降雨与低云，能见度偏低、阵风增强；注意风切变与湿滑条件。',
    visibilityKm: 6,
    cloudCoverPct: 96,
    precipLabelZh: '中雨',
    wind: { eastMps: 12, northMps: 7, turbulence: 0.35 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#3E4B5C',
      horizonDayHex: '#7D8C9B',
      zenithNightHex: '#090F18',
      horizonNightHex: '#1E2936',
      cloudFogDayHex: '#6F7D8B',
      cloudFogNightHex: '#151E29',
      blend: 0.9,
      sunTintHex: '#C9D4E0',
      sunTintBlend: 0.6,
      sunIntensity: 0.48,
      hemiIntensity: 0.88,
      hazeMultiplier: 3.4,
      starMultiplier: 0.05,
      sunDisk: 0.08,
    },
    clouds: {
      coverage: [2.0, 2.15, 1.9],
      width: 1.38,
      density: 1.22,
      thickness: 1.28,
      darkness: 0.74,
      opacity: 1.08,
      speciesBias: 0.1,
    },
    precipitation: { type: 'rain', intensity: 0.85 },
    lightning: 0,
    snowCover: 0,
  },
  snow: {
    id: 'snow',
    labelZh: '降雪',
    labelEn: 'SNOWFALL',
    shortEn: 'SNOW',
    summaryZh: '中雪与低云，地表逐渐积雪，天空冷灰；低温气流平稳偏冷。',
    visibilityKm: 2.5,
    cloudCoverPct: 92,
    precipLabelZh: '中雪',
    wind: { eastMps: 6, northMps: 4, turbulence: 0.22 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#7B8A99',
      horizonDayHex: '#CED7DF',
      zenithNightHex: '#131D2A',
      horizonNightHex: '#334354',
      cloudFogDayHex: '#D3DAE1',
      cloudFogNightHex: '#2C3847',
      blend: 0.86,
      sunTintHex: '#DDE7F0',
      sunTintBlend: 0.55,
      sunIntensity: 0.62,
      hemiIntensity: 1.06,
      hazeMultiplier: 3.8,
      starMultiplier: 0.1,
      sunDisk: 0.12,
    },
    clouds: {
      coverage: [1.9, 2.0, 1.8],
      width: 1.25,
      density: 1.1,
      thickness: 1.18,
      darkness: 0.36,
      opacity: 1.05,
      speciesBias: 0.02,
    },
    precipitation: { type: 'snow', intensity: 0.85 },
    lightning: 0,
    snowCover: 1,
  },
  storm: {
    id: 'storm',
    labelZh: '雷暴',
    labelEn: 'THUNDERSTORM',
    shortEn: 'STORM',
    summaryZh: '强对流、暴雨与频繁闪电，阵风和湍流最强；不适合低空目视飞行。',
    visibilityKm: 3,
    cloudCoverPct: 98,
    precipLabelZh: '雷阵雨',
    wind: { eastMps: 22, northMps: 12, turbulence: 0.65 },
    sky: {
      ...NEUTRAL_SKY,
      zenithDayHex: '#242D39',
      horizonDayHex: '#4B5867',
      zenithNightHex: '#060A11',
      horizonNightHex: '#121B27',
      cloudFogDayHex: '#4C5867',
      cloudFogNightHex: '#101822',
      blend: 0.96,
      sunTintHex: '#B8C8DA',
      sunTintBlend: 0.7,
      sunIntensity: 0.32,
      hemiIntensity: 0.72,
      hazeMultiplier: 4.8,
      starMultiplier: 0.03,
      sunDisk: 0.04,
    },
    clouds: {
      coverage: [2.35, 2.4, 2.1],
      width: 1.42,
      density: 1.34,
      thickness: 1.42,
      darkness: 0.92,
      opacity: 1.12,
      speciesBias: 0.2,
    },
    precipitation: { type: 'rain', intensity: 1.0 },
    lightning: 1.0,
    snowCover: 0,
  },
};

export const DEFAULT_WEATHER_ID: WeatherId = 'partly-cloudy';

export function isWeatherId(value: unknown): value is WeatherId {
  return typeof value === 'string' && (WEATHER_IDS as readonly string[]).includes(value);
}

/** Unknown/missing ids fall back to the neutral default so partial or corrupt state is safe. */
export function weatherPreset(id: unknown): WeatherPreset {
  return isWeatherId(id) ? WEATHER_PRESETS[id] : WEATHER_PRESETS[DEFAULT_WEATHER_ID];
}

export interface WeatherLabels {
  labelZh: string;
  labelEn: string;
  shortEn: string;
}

export function weatherLabels(id: unknown): WeatherLabels {
  const p = weatherPreset(id);
  return { labelZh: p.labelZh, labelEn: p.labelEn, shortEn: p.shortEn };
}

export function weatherWindPatch(id: unknown): WeatherWindPreset {
  const w = weatherPreset(id).wind;
  return { eastMps: w.eastMps, northMps: w.northMps, turbulence: w.turbulence };
}

/**
 * Deterministic lightning pulse in 0..1 using a double-stroke envelope.
 * Events repeat every 5.7 s of weather time; each window has one strike at a hashed offset
 * (0.35..3.55 s) with a primary stroke, a rebound and a decaying tail.
 */
export function lightningFlashAt(timeS: number, seed = 1): number {
  if (!Number.isFinite(timeS) || timeS < 0) return 0;
  const periodS = 5.7;
  const window = Math.floor(timeS / periodS);
  const local = timeS - window * periodS;
  const start = 0.35 + hashInt2(window, 17, (seed | 0) ^ 0x5bd1) * 3.2;
  const dt = local - start;
  if (dt < 0 || dt > 0.46) return 0;
  const first = Math.exp(-dt * 13.5);
  const second = dt > 0.10 ? 0.82 * Math.exp(-(dt - 0.10) * 17.0) : 0;
  const third = dt > 0.23 ? 0.46 * Math.exp(-(dt - 0.23) * 22.0) : 0;
  const attack = Math.min(1, dt / 0.012);
  return Math.min(1, Math.max(first, second, third) * attack);
}

/** First lightning flash at or after timeS within the next `searchS` seconds (0 when none found). */
export function nextLightningFlash(timeS: number, searchS = 6, seed = 1): { timeS: number; flash: number } | null {
  const step = 0.01;
  const start = Math.max(0, Number.isFinite(timeS) ? timeS : 0);
  const end = start + Math.max(0.1, searchS);
  for (let t = start; t <= end; t += step) {
    const f = lightningFlashAt(t, seed);
    if (f > 0.05) return { timeS: t, flash: f };
  }
  return null;
}
