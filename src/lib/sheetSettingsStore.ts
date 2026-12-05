import { loadStoredObject, saveStoredValues } from './storage';
import {
  DEFAULT_SECOND_PAGE,
  DEFAULT_SHEET_GEOMETRY,
  normalizeSheetGeometry,
  type LengthUnit,
  type Point,
  type QuarterTurn,
  type SecondPageSettings,
  type SheetGeometry,
} from '../plotter/sheetGeometry';

/** Настройки листа и превью: хранятся как JSON в локальном хранилище приложения и восстанавливаются при запуске. */
export const STUDIO_SETTINGS_KEY = 'openhand.studio.sheet.v1';

export interface StudioSettings {
  version: 1;
  geometry: SheetGeometry;
  secondPage: SecondPageSettings;
  showGostDimensions: boolean;
  showTravelMoves: boolean;
  separateLetters: boolean;
  /** Свободный межстрочный шаг в мм (geometry.lineStepMm) вместо шага раскладки по клетке. */
  freeLineSpacing: boolean;
  /** Отступ между абзацами задаётся в мм (paragraphGapMm) вместо процента от шага строк. */
  paragraphGapEnabled: boolean;
  /** Свободное место после абзаца, мм. */
  paragraphGapMm: number;
  unit: LengthUnit;
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  version: 1,
  geometry: DEFAULT_SHEET_GEOMETRY,
  secondPage: DEFAULT_SECOND_PAGE,
  showGostDimensions: false,
  showTravelMoves: true,
  separateLetters: false,
  freeLineSpacing: false,
  paragraphGapEnabled: false,
  paragraphGapMm: 5,
  unit: 'mm',
};

function finite(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function normalizePoint(value: unknown, fallback: Point): Point {
  const source = asRecord(value);
  return { x: finite(source.x, fallback.x, -10000, 10000), y: finite(source.y, fallback.y, -10000, 10000) };
}

export function normalizeSecondPage(input: unknown): SecondPageSettings {
  const source = asRecord(input);
  const defaults = DEFAULT_SECOND_PAGE;
  const points = Array.isArray(source.points) ? (source.points as unknown[]) : [];
  const turns: number[] = [0, 90, 180, 270];
  const rotation = Number(source.rotationDeg);
  return {
    enabled: Boolean(source.enabled),
    liftHeightMm: finite(source.liftHeightMm, defaults.liftHeightMm, 0.5, 200),
    points: [normalizePoint(points[0], defaults.points[0]), normalizePoint(points[1], defaults.points[1])],
    scaledPage: source.scaledPage === 1 ? 1 : 2,
    fontScale: finite(source.fontScale, defaults.fontScale, 0.2, 5),
    rotationDeg: (turns.includes(rotation) ? rotation : defaults.rotationDeg) as QuarterTurn,
    offsetXMm: finite(source.offsetXMm, 0, -1000, 1000),
    offsetYMm: finite(source.offsetYMm, 0, -1000, 1000),
  };
}

export function normalizeStudioSettings(input: unknown): StudioSettings {
  const source = asRecord(input);
  const defaults = DEFAULT_STUDIO_SETTINGS;
  return {
    version: 1,
    geometry: normalizeSheetGeometry(asRecord(source.geometry) as Partial<SheetGeometry>),
    secondPage: normalizeSecondPage(source.secondPage),
    showGostDimensions: typeof source.showGostDimensions === 'boolean' ? source.showGostDimensions : defaults.showGostDimensions,
    showTravelMoves: typeof source.showTravelMoves === 'boolean' ? source.showTravelMoves : defaults.showTravelMoves,
    separateLetters: typeof source.separateLetters === 'boolean' ? source.separateLetters : defaults.separateLetters,
    freeLineSpacing: typeof source.freeLineSpacing === 'boolean' ? source.freeLineSpacing : defaults.freeLineSpacing,
    paragraphGapEnabled: typeof source.paragraphGapEnabled === 'boolean' ? source.paragraphGapEnabled : defaults.paragraphGapEnabled,
    paragraphGapMm: finite(source.paragraphGapMm, defaults.paragraphGapMm, 0, 1000),
    unit: source.unit === 'cm' ? 'cm' : 'mm',
  };
}

export function loadStudioSettings(): StudioSettings {
  return normalizeStudioSettings(loadStoredObject<Record<string, unknown>>(STUDIO_SETTINGS_KEY, {}));
}

export function saveStudioSettings(settings: StudioSettings): boolean {
  try {
    return Boolean(saveStoredValues({ [STUDIO_SETTINGS_KEY]: JSON.stringify(settings) }));
  } catch {
    return false;
  }
}

/** Что настройки мода передают в раскладку текста и генератор задания. */
export interface LayoutOverrides {
  separateLetters: boolean;
  /** Ширина центрального разрыва, мм; 0 — выключен. */
  centerGapMm: number;
  /** Свободный шаг строк, мм (может быть 0); null — шаг раскладки. */
  lineStepMm: number | null;
  /** Свободное место после абзаца, мм (может быть 0); null — «Интервал после абзаца» в процентах. */
  paragraphGapMm: number | null;
}

export function layoutOverridesFrom(settings: StudioSettings): LayoutOverrides {
  return {
    separateLetters: settings.separateLetters,
    centerGapMm: settings.geometry.centerGapEnabled ? settings.geometry.centerGapMm : 0,
    lineStepMm: settings.freeLineSpacing ? settings.geometry.lineStepMm : null,
    paragraphGapMm: settings.paragraphGapEnabled ? settings.paragraphGapMm : null,
  };
}
