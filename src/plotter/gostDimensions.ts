/**
 * Размерные и выносные линии по ГОСТ 2.307 (ЕСКД) — ТОЛЬКО СЛОЙ ПРЕВЬЮ.
 *
 * Модуль возвращает отдельный объект PreviewOverlay (слой "preview-only"), а не
 * штрихи PlotStroke. Он не импортируется ни генератором траекторий, ни G-code,
 * ни слоем связи с контроллером; scripts/verify-overlay-isolation.mjs проверяет
 * это в CI. Размеры поэтому никогда не попадают на плоттер.
 *
 * Размещение: все размерные линии лежат ВНЕ листа (над ним и слева, итоговая ширина снизу), а выносные
 * линии начинаются на границе области письма и выходят через поля, не перекрывая текст.
 * Единицы: мм. Числа подписываются без единиц, с десятичной запятой (ГОСТ 2.307).
 */

import { fontSizeMm, type Point, type SecondPageSettings, type SheetGeometry } from './sheetGeometry';

export const GOST_2_307 = {
  /** Длина стрелки. */
  arrowLengthMm: 2.5,
  arrowWidthMm: 0.9,
  /** Выносная линия выступает за размерную на 1–5 мм. */
  extensionOvershootMm: 2,
  /** Зазор между контуром и началом выносной линии. */
  extensionGapMm: 1,
  /** Расстояние первой размерной линии от контура (не менее 10 мм). */
  firstDimOffsetMm: 10,
  /** Расстояние между параллельными размерными линиями (не менее 7 мм). */
  rowStepMm: 7,
  /** Высота цифр (не менее 3,5 мм). */
  textHeightMm: 3.5,
  textGapMm: 0.8,
  /** Сплошная тонкая линия (ГОСТ 2.303). */
  lineWeightMm: 0.25,
} as const;

export type OverlayPrimitive =
  | { kind: 'line'; from: Point; to: Point; weightMm: number }
  | { kind: 'arrow'; tip: Point; direction: Point; lengthMm: number; widthMm: number }
  | { kind: 'text'; at: Point; value: string; heightMm: number; anchor: 'start' | 'middle' | 'end'; rotationDeg: number };

export interface PreviewOverlay {
  readonly layer: 'preview-only';
  readonly primitives: readonly OverlayPrimitive[];
  /** Рамка, которую превью должно показать, чтобы размеры вне листа не обрезались. */
  readonly extent: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface GostOverlayOptions {
  /** Переключатель «Показать/скрыть размеры ГОСТ». */
  enabled: boolean;
  secondPage?: SecondPageSettings | null;
  /** Разворот тетради: поля по внешним краям, сгиб посередине. */
  spread?: boolean;
}

export function formatDimension(valueMm: number): string {
  return Number(valueMm.toFixed(2)).toString().replace('.', ',');
}

type Sink = OverlayPrimitive[];
const G = GOST_2_307;

const line = (out: Sink, from: Point, to: Point) => out.push({ kind: 'line', from, to, weightMm: G.lineWeightMm });
const arrow = (out: Sink, tip: Point, direction: Point) =>
  out.push({ kind: 'arrow', tip, direction, lengthMm: G.arrowLengthMm, widthMm: G.arrowWidthMm });

/** Размерная линия a→b со стрелками и числом; normal — в какую сторону от линии писать число. */
function dimensionLine(out: Sink, a: Point, b: Point, label: string, normal: Point, rotationDeg: number) {
  const span = Math.hypot(b.x - a.x, b.y - a.y);
  const reading = rotationDeg === 0 ? { x: 1, y: 0 } : { x: 0, y: -1 };
  const tail = G.arrowLengthMm + 2;
  if (span < 0.05) {
    out.push({ kind: 'text', at: { x: a.x + normal.x * G.textGapMm, y: a.y + normal.y * G.textGapMm }, value: label,
      heightMm: G.textHeightMm, anchor: 'middle', rotationDeg });
    return;
  }
  const ux = (b.x - a.x) / span;
  const uy = (b.y - a.y) / span;
  // Короткий размер: стрелки снаружи, направлены внутрь (ГОСТ 2.307).
  const inside = span >= 2 * G.arrowLengthMm + 1;
  if (inside) {
    line(out, a, b);
    arrow(out, a, { x: -ux, y: -uy });
    arrow(out, b, { x: ux, y: uy });
  } else {
    line(out, { x: a.x - ux * tail, y: a.y - uy * tail }, { x: b.x + ux * tail, y: b.y + uy * tail });
    arrow(out, a, { x: ux, y: uy });
    arrow(out, b, { x: -ux, y: -uy });
  }
  const textWidth = label.length * G.textHeightMm * 0.6;
  if (inside && textWidth <= span - 2 * G.arrowLengthMm) {
    out.push({ kind: 'text', at: { x: (a.x + b.x) / 2 + normal.x * G.textGapMm, y: (a.y + b.y) / 2 + normal.y * G.textGapMm },
      value: label, heightMm: G.textHeightMm, anchor: 'middle', rotationDeg });
  } else {
    const forward = reading.x * ux + reading.y * uy > 0;
    out.push({ kind: 'text',
      at: { x: b.x + ux * (tail + 1) + normal.x * G.textGapMm, y: b.y + uy * (tail + 1) + normal.y * G.textGapMm },
      value: label, heightMm: G.textHeightMm, anchor: forward ? 'start' : 'end', rotationDeg });
  }
}

/** Горизонтальный размер между x1 и x2 на высоте y; featureY — где лежат измеряемые элементы (откуда идут выносные линии). */
function horizontalDimension(out: Sink, x1: number, x2: number, y: number, label: string, featureY1: number, featureY2: number = featureY1) {
  const ends: Array<[number, number]> = [[x1, featureY1], [x2, featureY2]];
  ends.forEach(([x, featureY]) => {
    const d = y - featureY;
    if (Math.abs(d) < 0.01) line(out, { x, y: y - G.extensionOvershootMm }, { x, y: y + G.extensionOvershootMm });
    else {
      const s = Math.sign(d);
      line(out, { x, y: featureY + s * G.extensionGapMm }, { x, y: y + s * G.extensionOvershootMm });
    }
  });
  dimensionLine(out, { x: Math.min(x1, x2), y }, { x: Math.max(x1, x2), y }, label, { x: 0, y: -1 }, 0);
}

function verticalDimension(out: Sink, y1: number, y2: number, x: number, label: string, featureX1: number, featureX2: number = featureX1) {
  const ends: Array<[number, number]> = [[y1, featureX1], [y2, featureX2]];
  ends.forEach(([y, featureX]) => {
    const d = x - featureX;
    if (Math.abs(d) < 0.01) line(out, { x: x - G.extensionOvershootMm, y }, { x: x + G.extensionOvershootMm, y });
    else {
      const s = Math.sign(d);
      line(out, { x: featureX + s * G.extensionGapMm, y }, { x: x + s * G.extensionOvershootMm, y });
    }
  });
  dimensionLine(out, { x, y: Math.min(y1, y2) }, { x, y: Math.max(y1, y2) }, label, { x: -1, y: 0 }, -90);
}

export const EMPTY_OVERLAY: PreviewOverlay = {
  layer: 'preview-only',
  primitives: [],
  extent: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

export function buildGostOverlay(g: SheetGeometry, options: GostOverlayOptions): PreviewOverlay {
  if (!options.enabled) return EMPTY_OVERLAY;
  const out: Sink = [];
  const W = g.widthMm;
  const H = g.heightMm;
  const left = g.marginLeftMm;
  const right = g.marginRightMm;
  const top = g.marginTopMm;
  const bottom = g.marginBottomMm;
  const firstBaseline = top + fontSizeMm(g);
  const first = -G.firstDimOffsetMm;
  const second = first - G.rowStepMm;
  const third = second - G.rowStepMm;

  // Сверху (над листом): поля и центральный разрыв, затем шаг клетки, затем красная строка.
  // Выносные линии начинаются на верхней границе области письма и проходят только через верхнее поле.
  if (left > 0.05) horizontalDimension(out, 0, left, first, formatDimension(left), 0, top);
  if (right > 0.05) horizontalDimension(out, W - right, W, first, formatDimension(right), top, 0);
  if (g.centerGapEnabled && g.centerGapMm > 0) {
    const center = options.spread ? W / 2 : left + (W - left - right) / 2;
    horizontalDimension(out, center - g.centerGapMm / 2, center + g.centerGapMm / 2, first, formatDimension(g.centerGapMm), top, top);
  }
  horizontalDimension(out, left, left + g.cellMm, second, formatDimension(g.cellMm), top, top);
  if (g.redLineMm > 0.05) horizontalDimension(out, left, left + g.redLineMm, third, formatDimension(g.redLineMm), top, top);

  // Слева (за листом): межстрочный шаг, поля сверху и снизу, затем полная высота.
  // При шаге 0 стрелок нет, только число.
  verticalDimension(out, firstBaseline, firstBaseline + g.lineStepMm, first, formatDimension(g.lineStepMm), left, left);
  if (top > 0.05) verticalDimension(out, 0, top, second, formatDimension(top), 0, left);
  if (bottom > 0.05) verticalDimension(out, H - bottom, H, second, formatDimension(bottom), left, 0);
  verticalDimension(out, 0, H, third, formatDimension(H), 0, 0);

  // Снизу: полная ширина.
  horizontalDimension(out, 0, W, H + G.firstDimOffsetMm, formatDimension(W), H, H);

  // Калибровочные точки второй страницы: крест и координаты (внутри листа, маленькие).
  if (options.secondPage?.enabled) {
    options.secondPage.points.forEach((p, index) => {
      line(out, { x: p.x - 2, y: p.y }, { x: p.x + 2, y: p.y });
      line(out, { x: p.x, y: p.y - 2 }, { x: p.x, y: p.y + 2 });
      out.push({ kind: 'text', at: { x: p.x + 2.5, y: p.y - 1.5 }, heightMm: G.textHeightMm, anchor: 'start', rotationDeg: 0,
        value: `Т${index + 1} (${formatDimension(p.x)}; ${formatDimension(p.y)})` });
    });
  }

  const pad = Math.abs(third) + G.textHeightMm + 3;
  return {
    layer: 'preview-only',
    primitives: out,
    extent: { minX: -pad, minY: -pad, maxX: W + 2, maxY: H + G.firstDimOffsetMm + G.textHeightMm + 3 },
  };
}
