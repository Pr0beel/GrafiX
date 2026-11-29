/**
 * Физическая модель листа в реальных миллиметрах.
 *
 * Всё, что связано с геометрией листа (габариты, клетка, поля, красная строка,
 * высота букв, межстрочный шаг, центральный разрыв, вторая страница), хранится и
 * считается здесь в мм. Сантиметры существуют только на границе ввода/вывода
 * (toMm / fromMm / parseLengthInput).
 *
 * Модуль не зависит от UI и от генератора G-code.
 */

export type Point = { x: number; y: number };
export type LengthUnit = "mm" | "cm";

export const MM_PER_CM = 10;
/**
 * Доля em-квадрата, которую занимают строчные буквы. Это тот же запасной
 * коэффициент, что использует layoutText (FONT_EM * 0.55), пока высота тела букв
 * не измерена по самому шрифту.
 */
export const LOWERCASE_EM_RATIO = 0.55;
/** Две контрольные точки ближе этого расстояния дают неустойчивый поворот и масштаб. */
export const MIN_SECOND_PAGE_POINT_DISTANCE_MM = 20;

export const toMm = (value: number, unit: LengthUnit): number => (unit === "cm" ? value * MM_PER_CM : value);
export const fromMm = (valueMm: number, unit: LengthUnit): number => (unit === "cm" ? valueMm / MM_PER_CM : valueMm);

/**
 * Разбор числа, введённого с клавиатуры: принимает запятую и точку, «0», «0,1»,
 * «.5». Нижнего порога здесь нет, поэтому 0 и значения меньше 0,1 проходят как есть.
 * Возвращает миллиметры или null, если текст не число.
 */
export function parseLengthInput(text: string, unit: LengthUnit): number | null {
  const normalized = text.trim().replace(/\s+/g, "").replace(",", ".");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? toMm(value, unit) : null;
}

export interface SheetGeometry {
  widthMm: number;
  heightMm: number;
  /** Шаг клетки: 5 мм по умолчанию, можно любой. */
  cellMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  /** Красная строка (отступ первой строки абзаца). */
  redLineMm: number;
  lowercaseHeightMm: number;
  uppercaseHeightMm: number;
  /** Расстояние между базовыми линиями строк. Допустимо 0 и любые малые значения. */
  lineStepMm: number;
  /** Притягивать базовые линии к линиям клетки. По умолчанию выключено: интервал свободный. */
  snapToGrid: boolean;
  centerGapEnabled: boolean;
  /** Ширина пустого промежутка посередине области письма. */
  centerGapMm: number;
}

export const DEFAULT_SHEET_GEOMETRY: SheetGeometry = {
  widthMm: 210,
  heightMm: 297,
  cellMm: 5,
  marginTopMm: 10,
  marginBottomMm: 10,
  marginLeftMm: 20,
  marginRightMm: 10,
  redLineMm: 10,
  lowercaseHeightMm: 2.5,
  uppercaseHeightMm: 5,
  lineStepMm: 5,
  snapToGrid: false,
  centerGapEnabled: false,
  centerGapMm: 0,
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Минимальная область письма, которую поля не имеют права съесть. */
const MIN_WRITABLE_MM = 10;

export function normalizeSheetGeometry(input: Partial<SheetGeometry> = {}): SheetGeometry {
  const d = DEFAULT_SHEET_GEOMETRY;
  const base = { ...d, ...input };
  const widthMm = clamp(base.widthMm, 20, 2000, d.widthMm);
  const heightMm = clamp(base.heightMm, 20, 2000, d.heightMm);
  let left = clamp(base.marginLeftMm, 0, widthMm, d.marginLeftMm);
  let right = clamp(base.marginRightMm, 0, widthMm, d.marginRightMm);
  let top = clamp(base.marginTopMm, 0, heightMm, d.marginTopMm);
  let bottom = clamp(base.marginBottomMm, 0, heightMm, d.marginBottomMm);
  if (left + right > widthMm - MIN_WRITABLE_MM) {
    const k = (widthMm - MIN_WRITABLE_MM) / (left + right);
    left *= k;
    right *= k;
  }
  if (top + bottom > heightMm - MIN_WRITABLE_MM) {
    const k = (heightMm - MIN_WRITABLE_MM) / (top + bottom);
    top *= k;
    bottom *= k;
  }
  const writableWidth = widthMm - left - right;
  const lowercaseHeightMm = clamp(base.lowercaseHeightMm, 0.3, 100, d.lowercaseHeightMm);
  const centerGapMm = clamp(base.centerGapMm, 0, writableWidth * 0.9, 0);
  return {
    widthMm,
    heightMm,
    cellMm: clamp(base.cellMm, 0.5, 100, d.cellMm),
    marginLeftMm: left,
    marginRightMm: right,
    marginTopMm: top,
    marginBottomMm: bottom,
    redLineMm: clamp(base.redLineMm, 0, writableWidth * 0.5, d.redLineMm),
    lowercaseHeightMm,
    uppercaseHeightMm: clamp(base.uppercaseHeightMm, lowercaseHeightMm, 200, Math.max(lowercaseHeightMm, d.uppercaseHeightMm)),
    // Нижнего порога нет: 0 (строки накладываются) и 0,05 допустимы.
    lineStepMm: clamp(base.lineStepMm, 0, 1000, d.lineStepMm),
    snapToGrid: Boolean(base.snapToGrid),
    centerGapEnabled: Boolean(base.centerGapEnabled) && centerGapMm > 0,
    centerGapMm,
  };
}

export function writableArea(g: SheetGeometry) {
  return {
    left: g.marginLeftMm,
    top: g.marginTopMm,
    right: g.widthMm - g.marginRightMm,
    bottom: g.heightMm - g.marginBottomMm,
    width: g.widthMm - g.marginLeftMm - g.marginRightMm,
    height: g.heightMm - g.marginTopMm - g.marginBottomMm,
  };
}

/** Кегль (em) в мм, при котором строчные буквы получают заданную высоту. */
export function fontSizeMm(g: SheetGeometry, bodyRatio: number = LOWERCASE_EM_RATIO): number {
  return g.lowercaseHeightMm / Math.max(0.05, bodyRatio);
}

/** Сколько строк помещается; null, если шаг 0 (строки накладываются, предела нет). */
export function linesPerPage(g: SheetGeometry): number | null {
  if (g.lineStepMm <= 0) return null;
  const room = writableArea(g).height - fontSizeMm(g);
  return room < 0 ? 0 : Math.floor(room / g.lineStepMm) + 1;
}

/** Объект страницы в том виде, в каком его принимает layoutText из job.ts (всё в мм). */
export interface LayoutPage {
  pageWidth: number;
  pageHeight: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  fontSize: number;
  lineHeight: number;
  ruleStep?: number;
}

export function layoutPageMm(g: SheetGeometry, fontSizeOverrideMm?: number): LayoutPage {
  const page: LayoutPage = {
    pageWidth: g.widthMm,
    pageHeight: g.heightMm,
    left: g.marginLeftMm,
    top: g.marginTopMm,
    right: g.marginRightMm,
    bottom: g.marginBottomMm,
    fontSize: fontSizeOverrideMm ?? fontSizeMm(g),
    lineHeight: g.lineStepMm,
  };
  // layoutText привязывает базовые линии к клетке только при ruleStep > 0.
  if (g.snapToGrid) page.ruleStep = g.cellMm;
  return page;
}

/* ---------- Центральный отступ / разрыв ---------- */

export interface GapZone {
  startMm: number;
  endMm: number;
}

/** Зона по центру области письма (между полями), в координатах листа. */
export function centralGapZone(g: SheetGeometry): GapZone | null {
  if (!g.centerGapEnabled || g.centerGapMm <= 0) return null;
  const area = writableArea(g);
  const center = area.left + area.width / 2;
  return { startMm: center - g.centerGapMm / 2, endMm: center + g.centerGapMm / 2 };
}

/**
 * Куда поставить начало чернильного фрагмента шириной inkWidth, чтобы он не попал
 * в разрыв: если пересекает зону, он переезжает (с поднятым пером) на её правый край.
 */
export function shiftPastGap(x: number, inkWidth: number, zone: GapZone | null): number {
  if (!zone) return x;
  return x < zone.endMm && x + inkWidth > zone.startMm ? zone.endMm : x;
}

/* ---------- Вторая страница и калибровка по двум точкам ---------- */

export type QuarterTurn = 0 | 90 | 180 | 270;

export interface SecondPageSettings {
  enabled: boolean;
  /** Высота подъёма пера/стержня на время калибровки. */
  liftHeightMm: number;
  /** Две контрольные точки в координатах листа, мм. */
  points: [Point, Point];
  /** Какая страница пишется с масштабом fontScale: 2 — обычный сценарий, 1 — обратный. */
  scaledPage: 1 | 2;
  fontScale: number;
  /** Поворот листа в плоскости (вокруг центра), если точки не измерялись. */
  rotationDeg: QuarterTurn;
  offsetXMm: number;
  offsetYMm: number;
}

export const DEFAULT_SECOND_PAGE: SecondPageSettings = {
  enabled: false,
  liftHeightMm: 15,
  points: [{ x: 20, y: 20 }, { x: 190, y: 20 }],
  scaledPage: 2,
  fontScale: 1,
  rotationDeg: 180,
  offsetXMm: 0,
  offsetYMm: 0,
};

export function validateSecondPage(g: SheetGeometry, s: SecondPageSettings): string[] {
  const problems: string[] = [];
  s.points.forEach((p, index) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) problems.push(`Точка ${index + 1}: координаты не число.`);
    else if (p.x < 0 || p.y < 0 || p.x > g.widthMm || p.y > g.heightMm)
      problems.push(`Точка ${index + 1} лежит за пределами листа ${g.widthMm}×${g.heightMm} мм.`);
  });
  if (Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) < MIN_SECOND_PAGE_POINT_DISTANCE_MM)
    problems.push(`Контрольные точки ближе ${MIN_SECOND_PAGE_POINT_DISTANCE_MM} мм: поворот будет определён неточно.`);
  if (!(s.liftHeightMm > 0)) problems.push("Высота подъёма при калибровке должна быть больше 0.");
  if (!(s.fontScale > 0)) problems.push("Масштаб шрифта второй страницы должен быть больше 0.");
  return problems;
}

export type CalibrationStep =
  | { kind: "lift"; heightMm: number }
  | { kind: "goto"; label: string; target: Point }
  | { kind: "wait"; reason: string };

/** Порядок калибровки: высоко поднять перо, выйти на точку 1, подтверждение, точка 2, подтверждение. */
export function calibrationSequence(s: SecondPageSettings): CalibrationStep[] {
  return [
    { kind: "lift", heightMm: s.liftHeightMm },
    { kind: "goto", label: "Контрольная точка 1", target: s.points[0] },
    { kind: "wait", reason: "Совместите перо с отметкой 1 и подтвердите." },
    { kind: "goto", label: "Контрольная точка 2", target: s.points[1] },
    { kind: "wait", reason: "Совместите перо с отметкой 2 и подтвердите." },
  ];
}

/**
 * Преобразование подобия (поворот + одинаковый масштаб + сдвиг), переводящее две
 * номинальные точки в две измеренные. Для пары точек оно определено однозначно.
 */
export function fitTwoPointTransform(nominal: [Point, Point], measured: [Point, Point]): (p: Point) => Point {
  const ax = nominal[1].x - nominal[0].x, ay = nominal[1].y - nominal[0].y;
  const bx = measured[1].x - measured[0].x, by = measured[1].y - measured[0].y;
  const aLength = Math.hypot(ax, ay);
  if (aLength < MIN_SECOND_PAGE_POINT_DISTANCE_MM || Math.hypot(bx, by) < 1e-6)
    throw new Error(`Контрольные точки должны быть не ближе ${MIN_SECOND_PAGE_POINT_DISTANCE_MM} мм друг от друга.`);
  // z = b / a как отношение комплексных чисел: модуль — масштаб, аргумент — поворот.
  const denominator = ax * ax + ay * ay;
  const zr = (bx * ax + by * ay) / denominator;
  const zi = (by * ax - bx * ay) / denominator;
  return (p) => {
    const dx = p.x - nominal[0].x, dy = p.y - nominal[0].y;
    return { x: measured[0].x + dx * zr - dy * zi, y: measured[0].y + dx * zi + dy * zr };
  };
}

/**
 * Преобразование координат листа для второй страницы. Если пользователь
 * подтвердил реальные положения двух точек (measured), используется подгонка по
 * ним, иначе — заданные поворот вокруг центра листа и смещение.
 */
export function secondPageTransform(g: SheetGeometry, s: SecondPageSettings, measured?: [Point, Point]): (p: Point) => Point {
  if (measured) return fitTwoPointTransform(s.points, measured);
  const cx = g.widthMm / 2, cy = g.heightMm / 2;
  const angle = (s.rotationDeg * Math.PI) / 180;
  const cos = Math.round(Math.cos(angle)), sin = Math.round(Math.sin(angle));
  return (p) => {
    const dx = p.x - cx, dy = p.y - cy;
    return { x: cx + dx * cos - dy * sin + s.offsetXMm, y: cy + dx * sin + dy * cos + s.offsetYMm };
  };
}

/** Кегль (em, мм) для страницы 1 или 2 с учётом того, какая из них масштабируется. */
export function fontSizeMmForPage(g: SheetGeometry, s: SecondPageSettings, page: 1 | 2): number {
  const base = fontSizeMm(g);
  if (!s.enabled) return base;
  const scale = clamp(s.fontScale, 0.2, 5, 1);
  return page === s.scaledPage ? base * scale : base;
}
