/**
 * Карта высот открытой тетради по 6 точкам.
 *
 * У развёрнутой тетради левая и правая страницы лежат на разной высоте, а у корешка бумага изогнута.
 * Для каждой из шести точек хранится высота бумаги в миллиметрах относительно той, на которой настроено
 * касание пера: «+» — бумага выше (ближе к перу), «−» — ниже. Перо опускается ровно до нужной высоты,
 * а подъём подбирается по зоне: над высокой страницей — с запасом, над низкой — короче и быстрее.
 */

export type SpreadHeightMode = "smooth" | "pages";

export interface SpreadHeightConfig {
  enabled: boolean;
  mode: SpreadHeightMode;
  /** Высоты шести точек, мм: слева сверху, слева снизу, корешок сверху, корешок снизу, справа сверху, справа снизу. */
  heights: number[];
  /**
   * Для сервопривода: прижим в каждой точке, % хода от «опущено» (0) до «поднято» (100).
   * Перо останавливается на этой доле хода: на высокой странице — выше, чтобы не продавить бумагу.
   */
  press: number[];
  /** Дополнительный запас подъёма над самой высокой частью, мм. */
  highMargin: number;
  /** Подъём над самой низкой частью, % от обычного. */
  lowLiftPercent: number;
}

export interface SpreadPointInfo {
  index: number;
  number: number;
  name: string;
  short: string;
  /** Положение точки на развороте, доли ширины и высоты листа. */
  u: number;
  v: number;
  column: 0 | 1 | 2;
  row: 0 | 1;
}

export const SPREAD_POINTS: readonly SpreadPointInfo[] = [
  { index: 0, number: 1, name: "Слева сверху", short: "Л↑", u: 0.12, v: 0.12, column: 0, row: 0 },
  { index: 1, number: 2, name: "Слева снизу", short: "Л↓", u: 0.12, v: 0.88, column: 0, row: 1 },
  { index: 2, number: 3, name: "Корешок сверху", short: "К↑", u: 0.5, v: 0.12, column: 1, row: 0 },
  { index: 3, number: 4, name: "Корешок снизу", short: "К↓", u: 0.5, v: 0.88, column: 1, row: 1 },
  { index: 4, number: 5, name: "Справа сверху", short: "П↑", u: 0.88, v: 0.12, column: 2, row: 0 },
  { index: 5, number: 6, name: "Справа снизу", short: "П↓", u: 0.88, v: 0.88, column: 2, row: 1 },
];

export const SPREAD_HEIGHT_LIMIT_MM = 10;

export const DEFAULT_SPREAD_HEIGHT: SpreadHeightConfig = {
  enabled: false,
  mode: "smooth",
  heights: [0, 0, 0, 0, 0, 0],
  press: [0, 0, 0, 0, 0, 0],
  highMargin: 0.6,
  lowLiftPercent: 60,
};

function finite(value: unknown, fallback: number, min: number, max: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export function normalizeSpreadHeight(value: unknown): SpreadHeightConfig {
  const incoming = (value && typeof value === "object" ? value : {}) as Partial<SpreadHeightConfig>;
  const heights = Array.isArray(incoming.heights) ? incoming.heights : [];
  return {
    enabled: incoming.enabled === true,
    mode: incoming.mode === "pages" ? "pages" : "smooth",
    heights: SPREAD_POINTS.map((point) =>
      Math.round(finite(heights[point.index], 0, -SPREAD_HEIGHT_LIMIT_MM, SPREAD_HEIGHT_LIMIT_MM) * 100) / 100),
    press: SPREAD_POINTS.map((point) =>
      Math.round(finite((incoming.press ?? [])[point.index], 0, 0, 100))),
    highMargin: finite(incoming.highMargin, DEFAULT_SPREAD_HEIGHT.highMargin, 0, 3),
    lowLiftPercent: Math.round(finite(incoming.lowLiftPercent, DEFAULT_SPREAD_HEIGHT.lowLiftPercent, 30, 100)),
  };
}

export const SPREAD_PRESS_LIMIT_PERCENT = 100;

const COLUMNS = [SPREAD_POINTS[0]!.u, SPREAD_POINTS[2]!.u, SPREAD_POINTS[4]!.u];
const ROWS = [SPREAD_POINTS[0]!.v, SPREAD_POINTS[1]!.v];

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Высота в столбце: по вертикали между верхней и нижней точками. */
function columnHeight(heights: number[], column: 0 | 1 | 2, v: number) {
  const top = heights[column * 2] ?? 0;
  const bottom = heights[column * 2 + 1] ?? 0;
  const t = Math.min(1, Math.max(0, (v - ROWS[0]!) / (ROWS[1]! - ROWS[0]!)));
  return top + (bottom - top) * smooth(t);
}

/** Высота бумаги, мм, в точке разворота с долями (u, v) от ширины и высоты листа. */
export function spreadHeightAt(config: SpreadHeightConfig, u: number, v: number, values: number[] = config.heights): number {
  const h = values;
  if (config.mode === "pages") {
    // Каждая страница — своя высота (по двум её точкам); у самого корешка плавный переход.
    const edge = 0.05;
    const left = columnHeight(h, 0, v);
    const right = columnHeight(h, 2, v);
    const spine = columnHeight(h, 1, v);
    if (Math.abs(u - 0.5) <= edge) {
      const t = (u - (0.5 - edge)) / (2 * edge);
      const side = t < 0.5 ? left : right;
      const blend = 1 - Math.abs(t - 0.5) * 2;
      return side + (spine - side) * smooth(Math.max(0, Math.min(1, blend)));
    }
    return u < 0.5 ? left : right;
  }
  const clamped = Math.min(COLUMNS[2]!, Math.max(COLUMNS[0]!, u));
  const index = clamped <= COLUMNS[1]! ? 0 : 1;
  const from = COLUMNS[index]!;
  const to = COLUMNS[index + 1]!;
  const t = smooth((clamped - from) / (to - from));
  const a = columnHeight(h, index as 0 | 1, v);
  const b = columnHeight(h, (index + 1) as 1 | 2, v);
  return a + (b - a) * t;
}

type Point = { x: number; y: number };

export interface SpreadSurface {
  /** Смещение Z (в единицах оси Z/E) для точки станочных координат: высота бумаги × направление «вверх». */
  offsetAt(point: Point): number;
  /** Положение пера «опущено» в этой точке. */
  downZ(point: Point): number;
  /** Положение пера «поднято» для переезда из A в B: над самой высокой точкой пути плюс запас по зоне. */
  travelZ(from: Point, to: Point | null): number;
  /** Положение пера, безопасное над всем разворотом. */
  safeZ(): number;
}

/**
 * Поверхность для генератора задания. Возвращает null, если карта высот выключена или перо не шаговое:
 * тогда задание строится как раньше.
 */
export function createSpreadSurface(
  config: any,
  transform: (point: Point) => Point,
  upDirection: number,
  baseClearance: number,
): SpreadSurface | null {
  const map: SpreadHeightConfig | undefined = config.spreadHeight;
  if (!map || map.enabled !== true) return null;
  if (!["stepper", "estepper"].includes(config.penMode) || config.profile === "ebb") return null;
  const width = Number(config.workAreaWidth);
  const height = Number(config.workAreaHeight);
  if (!(width > 0) || !(height > 0)) return null;
  const normalized = normalizeSpreadHeight(map);
  if (normalized.heights.every((value) => value === 0)) return null;

  // Станочные координаты → координаты листа: преобразование аффинное, поэтому обращаем его матрицей 2×2.
  const origin = transform({ x: 0, y: 0 });
  const ex = transform({ x: 1, y: 0 });
  const ey = transform({ x: 0, y: 1 });
  const a = ex.x - origin.x, b = ey.x - origin.x, c = ex.y - origin.y, d = ey.y - origin.y;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  const pageOffsetX = Number(config.pageOffsetX) || 0;
  const toSheet = (point: Point) => {
    const px = point.x - origin.x, py = point.y - origin.y;
    return { x: (d * px - b * py) / det + pageOffsetX, y: (-c * px + a * py) / det };
  };
  const heightAt = (point: Point) => {
    const sheet = toSheet(point);
    return spreadHeightAt(normalized, sheet.x / width, sheet.y / height);
  };
  const zDown = Number(config.zDown);
  const all = normalized.heights;
  const lowest = Math.min(...all, 0);
  const highest = Math.max(...all, 0);
  const range = highest - lowest;
  const clearance = Math.max(0.2, Number(baseClearance) || 1);
  const lowFactor = normalized.lowLiftPercent / 100;
  const round = (value: number) => Math.round(value * 1000) / 1000;

  const travelHeights = (from: Point, to: Point | null) => {
    const target = to ?? from;
    const length = Math.hypot(target.x - from.x, target.y - from.y);
    const steps = Math.max(1, Math.min(32, Math.ceil(length / 8)));
    let max = -Infinity;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      max = Math.max(max, heightAt({ x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t }));
    }
    return max;
  };

  return {
    offsetAt: (point) => round(upDirection * heightAt(point)),
    downZ: (point) => round(zDown + upDirection * heightAt(point)),
    travelZ: (from, to) => {
      const top = travelHeights(from, to);
      const zone = range > 0.3 ? Math.min(1, Math.max(0, (top - lowest) / range)) : 1;
      const lift = Math.max(0.4, clearance * (lowFactor + (1 - lowFactor) * zone) + normalized.highMargin * zone);
      return round(zDown + upDirection * (top + lift));
    },
    safeZ: () => round(zDown + upDirection * (highest + clearance + normalized.highMargin)),
  };
}

export interface ServoSurface {
  /** Положение сервопривода «опущено» для штриха, начинающегося в этой точке (в единицах привода). */
  downValue(point: Point): number;
  /** Положение «поднято» для переезда из A в B: над самым высоким местом пути, на низкой странице короче. */
  travelValue(from: Point, to: Point | null): number;
}

/**
 * Карта прижима для сервопривода: пишущее положение в каждой точке лежит между «опущено» и «поднято».
 * Null, если карта выключена, перо не сервопривод (GRBL M3 / Marlin M280) или прижим везде нулевой.
 */
export function createServoSurface(config: any, transform: (point: Point) => Point): ServoSurface | null {
  const map: SpreadHeightConfig | undefined = config.spreadHeight;
  if (!map || map.enabled !== true) return null;
  if (config.penMode !== "servo" || !["grbl", "marlin"].includes(config.profile)) return null;
  const width = Number(config.workAreaWidth);
  const height = Number(config.workAreaHeight);
  const down = Number(config.penDown);
  const up = Number(config.penUp);
  if (!(width > 0) || !(height > 0) || !Number.isFinite(down) || !Number.isFinite(up) || down === up) return null;
  const normalized = normalizeSpreadHeight(map);
  if (normalized.press.every((value) => value === 0)) return null;

  const origin = transform({ x: 0, y: 0 });
  const ex = transform({ x: 1, y: 0 });
  const ey = transform({ x: 0, y: 1 });
  const a = ex.x - origin.x, b = ey.x - origin.x, c = ex.y - origin.y, d = ey.y - origin.y;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  const pageOffsetX = Number(config.pageOffsetX) || 0;
  const pressAt = (point: Point) => {
    const px = point.x - origin.x, py = point.y - origin.y;
    const sheetX = (d * px - b * py) / det + pageOffsetX;
    const sheetY = (-c * px + a * py) / det;
    return Math.min(100, Math.max(0, spreadHeightAt(normalized, sheetX / width, sheetY / height, normalized.press)));
  };
  const lowest = Math.min(...normalized.press);
  const highest = Math.max(...normalized.press);
  const range = highest - lowest;
  const lowFactor = normalized.lowLiftPercent / 100;
  const toValue = (percent: number) => Math.round(down + (up - down) * (percent / 100));

  return {
    downValue: (point) => toValue(pressAt(point)),
    travelValue: (from, to) => {
      const target = to ?? from;
      const length = Math.hypot(target.x - from.x, target.y - from.y);
      const steps = Math.max(1, Math.min(32, Math.ceil(length / 8)));
      let top = 0;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        top = Math.max(top, pressAt({ x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t }));
      }
      const zone = range > 3 ? Math.min(1, Math.max(0, (top - lowest) / range)) : 1;
      // Над самой высокой частью поднимаем полностью, над низкой — только на часть хода: короче и быстрее.
      const lift = top + (100 - top) * (lowFactor + (1 - lowFactor) * zone);
      return toValue(Math.min(100, lift));
    },
  };
}
