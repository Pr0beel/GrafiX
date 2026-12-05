import { NOTEBOOK_CELL_MM } from '../lib/notebookGrid';
import { normalizeSheetGeometry, type SheetGeometry } from './sheetGeometry';

const PX_TO_MM = 25.4 / 96;

/** Миллиметровая страница, как она считается раскладкой текста (все поля действительны в мм). */
export interface LayoutPageLike {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  fontSize?: number;
  lineHeight?: number;
}

export interface PreviewOverrides {
  /** Ширина центрального разрыва, мм; 0 — без разрыва. */
  centerGapMm?: number;
  /** Свободный шаг строк, мм, если задан. */
  lineStepMm?: number | null;
}

function numberOr(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/**
 * Геометрия листа для превью: габариты — из метрики страницы (пиксели 96 dpi → мм), поля и кегль — из реальной
 * миллиметровой страницы раскладки. Для разворота правое поле берётся зеркальным к левому
 * (поля тетради — по внешним краям). Центральный разрыв и свободный шаг строк принимаются из тех же
 * переопределений, что и раскладка, поэтому превью показывает то, что будет написано.
 */
export function previewGeometry(
  metrics: { width: number; height: number },
  page: LayoutPageLike | undefined,
  spread: boolean,
  overrides: PreviewOverrides = {},
): SheetGeometry {
  const left = Math.max(0, numberOr(page?.left, 20));
  const top = Math.max(0, numberOr(page?.top, 10));
  const right = spread ? left : Math.max(0, numberOr(page?.right, 10));
  const bottom = Math.max(0, numberOr(page?.bottom, 0));
  const fontSize = Math.max(1, numberOr(page?.fontSize, 5));
  const free = typeof overrides.lineStepMm === 'number' && Number.isFinite(overrides.lineStepMm) && overrides.lineStepMm >= 0;
  const gap = Math.max(0, numberOr(overrides.centerGapMm, 0));
  return normalizeSheetGeometry({
    widthMm: metrics.width * PX_TO_MM,
    heightMm: metrics.height * PX_TO_MM,
    cellMm: NOTEBOOK_CELL_MM,
    marginLeftMm: left,
    marginRightMm: right,
    marginTopMm: top,
    marginBottomMm: bottom,
    redLineMm: 0,
    lowercaseHeightMm: fontSize * 0.55,
    uppercaseHeightMm: fontSize * 0.7,
    lineStepMm: free ? (overrides.lineStepMm as number) : Math.max(0, numberOr(page?.lineHeight, NOTEBOOK_CELL_MM)),
    centerGapEnabled: gap > 0,
    centerGapMm: gap,
  });
}
