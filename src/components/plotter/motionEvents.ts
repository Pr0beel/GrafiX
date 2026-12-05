export type PlotterMotion =
  | { type: "jog"; dx: number; dy: number }
  | { type: "pen"; down: boolean }
  | { type: "home" };

export const PLOTTER_MOTION_EVENT = "openhand:plotter-motion";

/** Сообщает визуализатору, какое движение пользователь только что запросил. */
export function emitPlotterMotion(detail: PlotterMotion) {
  try {
    window.dispatchEvent(new CustomEvent(PLOTTER_MOTION_EVENT, { detail }));
  } catch {
    /* визуализация необязательна */
  }
}
