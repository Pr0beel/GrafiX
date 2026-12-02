import { useRef } from "react";

export default function PanelResizeHandle({
  width,
  onChange,
  side = "right",
  className = "",
  min = 260,
  max = 600,
  maxViewportShare = 0.65,
  resetWidth = 320,
  label = "Ширина панели настроек",
}: {
  width: number;
  onChange: (width: number) => void;
  /** Сторона окна, у которой стоит панель: у правой панели ширина растёт при движении влево. */
  side?: "left" | "right";
  className?: string;
  min?: number;
  max?: number;
  maxViewportShare?: number;
  resetWidth?: number;
  label?: string;
}) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const clamp = (value: number) =>
    Math.round(Math.max(min, Math.min(Math.min(max, window.innerWidth * maxViewportShare), value)));
  const direction = side === "right" ? -1 : 1;
  return <div className={`panel-resize-handle ${className}`} role="separator" tabIndex={0}
    aria-label={label} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    title="Потяните для изменения ширины. Двойной щелчок — сброс."
    onPointerDown={event => { event.preventDefault(); drag.current = { x: event.clientX, width }; event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove={event => { if (drag.current) onChange(clamp(drag.current.width + (event.clientX - drag.current.x) * direction)); }}
    onPointerUp={event => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
    onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
    onDoubleClick={() => onChange(resetWidth)}
    onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); onChange(clamp(width + (event.key === "ArrowRight" ? 20 : -20) * direction)); } }} />;
}
