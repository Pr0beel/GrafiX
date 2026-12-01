import { useEffect, useRef, useState } from "react";
import { PLOTTER_MOTION_EVENT, type PlotterMotion } from "./motionEvents";

const EBB_MIN = 7500;
const EBB_MAX = 28000;
const rawToPercent = (raw: number) => Math.max(0, Math.min(100, Math.round(((raw - EBB_MIN) / (EBB_MAX - EBB_MIN)) * 100)));

const X_MIN = 30;
const X_MAX = 290;
const PAPER_Y = 112;

type Trail = { from: number; to: number };

/**
 * Вид сбоку: каретка с пером над листом. Реагирует на кнопки крестовины, подъём/опускание пера и Homing.
 * Это схема: она показывает, что делает кнопка, а не реальное положение пера.
 */
export default function PlotterVisualizer({ workspace, compact = false }: { workspace?: any; compact?: boolean }) {
  const [x, setX] = useState((X_MIN + X_MAX) / 2);
  const [penDown, setPenDown] = useState(false);
  const [trail, setTrail] = useState<Trail[]>([]);
  const [arrow, setArrow] = useState<"left" | "right" | "up" | "down" | null>(null);
  const xRef = useRef(x);
  const downRef = useRef(penDown);
  const timer = useRef<number | undefined>(undefined);
  xRef.current = x;
  downRef.current = penDown;

  useEffect(() => {
    const flash = (dir: typeof arrow) => {
      setArrow(dir);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setArrow(null), 900);
    };
    const move = (to: number) => {
      const next = Math.max(X_MIN, Math.min(X_MAX, to));
      if (downRef.current && next !== xRef.current) setTrail((t) => [...t.slice(-12), { from: xRef.current, to: next }]);
      setX(next);
    };
    const onMotion = (event: Event) => {
      const d = (event as CustomEvent<PlotterMotion>).detail;
      if (!d) return;
      if (d.type === "pen") setPenDown(d.down);
      else if (d.type === "home") { setTrail([]); move(X_MIN); flash("left"); }
      else if (d.dx) { move(xRef.current + Math.sign(d.dx) * Math.min(60, 12 + Math.abs(d.dx))); flash(d.dx > 0 ? "right" : "left"); }
      else if (d.dy) flash(d.dy < 0 ? "up" : "down");
    };
    window.addEventListener(PLOTTER_MOTION_EVENT, onMotion);
    return () => { window.removeEventListener(PLOTTER_MOTION_EVENT, onMotion); window.clearTimeout(timer.current); };
  }, []);

  const config = workspace?.config;
  const raw = config ? (penDown ? config.penDown : config.penUp) : undefined;
  const percent = config?.profile === "ebb" && typeof raw === "number" ? rawToPercent(raw) : null;

  return (
    <figure className={`plotter-visual${compact ? " is-compact" : ""}`} aria-label="Схема станка, вид сбоку">
      <svg viewBox="0 0 320 150" role="img" aria-label={penDown ? "Перо опущено на лист" : "Перо поднято над листом"}>
        <rect x="14" y="20" width="292" height="8" rx="4" className="pv-rail" />
        <g className="pv-carriage" style={{ transform: `translateX(${x}px)` }}>
          <rect x="-22" y="12" width="44" height="24" rx="6" className="pv-body" />
          <circle cx="-12" cy="36" r="3" className="pv-wheel" />
          <circle cx="12" cy="36" r="3" className="pv-wheel" />
          <g className="pv-pen" style={{ transform: `translateY(${penDown ? 38 : 0}px)` }}>
            <rect x="-4" y="36" width="8" height="32" rx="2" className="pv-barrel" />
            <path d="M-4 68 L4 68 L0 78 Z" className="pv-tip" />
          </g>
        </g>
        <rect x="14" y={PAPER_Y + 6} width="292" height="10" rx="3" className="pv-paper" />
        <rect x="14" y={PAPER_Y + 16} width="292" height="14" rx="3" className="pv-bed" />
        {trail.map((t, i) => (
          <line key={i} x1={t.from} x2={t.to} y1={PAPER_Y + 5} y2={PAPER_Y + 5} className="pv-ink" />
        ))}
        {arrow === "left" && <path d="M60 62 H30 M38 54 L30 62 L38 70" className="pv-arrow" />}
        {arrow === "right" && <path d="M260 62 H290 M282 54 L290 62 L282 70" className="pv-arrow" />}
        {(arrow === "up" || arrow === "down") && (
          <text x="160" y="140" textAnchor="middle" className="pv-note">{arrow === "up" ? "Y+ · вперёд (вглубь листа)" : "Y− · назад (к себе)"}</text>
        )}
      </svg>
      <figcaption>
        <span>Перо: <b>{penDown ? "опущено" : "поднято"}</b>{percent !== null ? ` · ${percent}%` : ""}</span>
        {workspace && !workspace.connected
          ? <small>Демо · плоттер не подключён</small>
          : !compact && <small>Схема: показывает действие кнопок, а не реальное положение.</small>}
      </figcaption>
    </figure>
  );
}
