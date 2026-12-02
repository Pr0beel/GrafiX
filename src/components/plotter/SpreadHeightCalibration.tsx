import { useEffect, useRef, useState } from "react";
import Toggle from "../settings/controls/Toggle";
import {
  DEFAULT_SPREAD_HEIGHT,
  normalizeSpreadHeight,
  SPREAD_HEIGHT_LIMIT_MM,
  SPREAD_POINTS,
  type SpreadHeightConfig,
} from "../../plotter/spreadHeight";
import { automaticPenUpPosition } from "../../plotter/penLift";

/** Плавно приводит показанные высоты к заданным — страницы и кубики «оседают» на новое значение. */
function useTweenedHeights(target: number[]) {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  shownRef.current = shown;
  const key = target.join("|");
  useEffect(() => {
    const from = [...shownRef.current];
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 320);
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      setShown(target.map((value, index) => (from[index] ?? 0) + (value - (from[index] ?? 0)) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shown;
}

const SCALE = 7; // пикселей схемы на миллиметр высоты
const POSITIONS: [number, number][] = [
  [64, 70], [64, 164], [210, 62], [210, 172], [356, 70], [356, 164],
];
const fmt = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`;

function Cube({ x, y, active, label, delay }: { x: number; y: number; active: boolean; label: string; delay: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className={`spread-cube${active ? " is-active" : ""}`}>
      <g className="spread-cube-body" style={{ animationDelay: `${delay}s` }}>
        <path className="cube-left" d="M-11 -4 L0 2 L0 15 L-11 9 Z" />
        <path className="cube-right" d="M11 -4 L0 2 L0 15 L11 9 Z" />
        <path className="cube-top" d="M0 -10 L11 -4 L0 2 L-11 -4 Z" />
        <text className="cube-number" x="0" y="-2.2" textAnchor="middle">{label}</text>
      </g>
    </g>
  );
}

export default function SpreadHeightCalibration({ workspace }: { workspace: any }) {
  const { config, connected, running, calibrationActive, plotter } = workspace;
  const map: SpreadHeightConfig = normalizeSpreadHeight(config.spreadHeight ?? DEFAULT_SPREAD_HEIGHT);
  const stepper = ["stepper", "estepper"].includes(config.penMode) && config.profile !== "ebb";
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const shown = useTweenedHeights(map.heights);
  const point = SPREAD_POINTS[selected]!;
  const locked = !stepper || running || calibrationActive || plotter.operationBusy || plotter.status === "connecting";

  const update = (patch: Partial<SpreadHeightConfig>) => {
    if (locked) return;
    workspace.updateConfig("spreadHeight", normalizeSpreadHeight({ ...map, ...patch }));
  };
  const setHeight = (index: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const heights = [...map.heights];
    heights[index] = Math.max(-SPREAD_HEIGHT_LIMIT_MM, Math.min(SPREAD_HEIGHT_LIMIT_MM, Math.round(value * 100) / 100));
    update({ heights, enabled: map.enabled });
  };

  const upSign = Math.sign(automaticPenUpPosition(config) - config.zDown) || (config.zUpDirection === 1 ? 1 : -1);
  const baseLift = Math.abs(automaticPenUpPosition(config) - config.zDown);
  const canMove = connected && stepper && !locked && !workspace.emergencyStopped && workspace.originConfirmed;
  const canTouch = canMove && workspace.penReferenceConfirmed && workspace.penSetupPosition !== null;
  const run = async (action: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await action();
      if (result !== false) setNotice(done);
    } finally {
      setBusy(false);
    }
  };
  const gotoPoint = () => run(
    () => workspace.moveToSheetPoint(point.u * Number(config.workAreaWidth), point.v * Number(config.workAreaHeight)),
    `Перо над точкой ${point.number}. Опустите его и подберите высоту.`,
  );
  const touchPoint = () => run(
    () => workspace.pen(false, Number((config.zDown + upSign * (map.heights[selected] ?? 0)).toFixed(3))),
    "Перо опущено с учётом высоты точки. Если оно не касается бумаги или давит, поправьте значение.",
  );
  const liftPoint = () => run(
    () => workspace.pen(true, Number((config.zDown + upSign * ((map.heights[selected] ?? 0) + baseLift)).toFixed(3))),
    "Перо поднято над точкой.",
  );

  // Страницы разворота: углы поднимаются вместе с высотой соседних точек.
  const lift = (index: number) => -(shown[index] ?? 0) * SCALE;
  const leftPage = `24,${34 + lift(0)} 210,${26 + lift(2)} 210,${208 + lift(3)} 24,${214 + lift(1)}`;
  const rightPage = `210,${26 + lift(2)} 396,${34 + lift(4)} 396,${214 + lift(5)} 210,${208 + lift(3)}`;
  const hint = !stepper
    ? "Карта высот работает с шаговым пером Z/E. Для сервопривода высота страницы не регулируется."
    : null;

  return (
    <section className="device-card spread-calibration" id="device-spread" aria-labelledby="device-spread-title">
      <div className="device-card-head">
        <h2 id="device-spread-title">Высота разворота тетради · 6 точек</h2>
        <span className={`device-status-pill${map.enabled && stepper ? " is-on" : ""}`}>{map.enabled && stepper ? "Включена" : "Выключена"}</span>
      </div>
      <p className="device-hint">
        У открытой тетради левая и правая страницы лежат на разной высоте. Задайте высоту бумаги в каждой точке: перо будет
        опускаться ровно до неё, на высокой странице подниматься с запасом, а на низкой — меньше и быстрее.
      </p>
      {hint && <p className="plotter-warning">{hint}</p>}
      <Toggle
        checked={map.enabled && stepper}
        onChange={(value) => update({ enabled: value })}
        label="Учитывать высоту страниц при записи"
      />
      <div className="spread-controls">
        <div className="oh-segmented" role="group" aria-label="Способ учёта высоты">
          <button type="button" aria-pressed={map.mode === "smooth"} disabled={locked} onClick={() => update({ mode: "smooth" })}>Плавно по развороту</button>
          <button type="button" aria-pressed={map.mode === "pages"} disabled={locked} onClick={() => update({ mode: "pages" })}>По страницам</button>
        </div>
      </div>

      <svg className="spread-figure" viewBox="0 0 420 250" role="group" aria-label="Разворот тетради: шесть точек высоты">
        <polygon className="spread-page spread-page-left" points={leftPage} />
        <polygon className="spread-page spread-page-right" points={rightPage} />
        <path className="spread-rules" d={`M44 ${96 + lift(0) * 0.6} H200 M44 ${124 + lift(0) * 0.4} H200 M44 ${152 + lift(1) * 0.4} H200 M220 ${96 + lift(4) * 0.6} H376 M220 ${124 + lift(4) * 0.4} H376 M220 ${152 + lift(5) * 0.4} H376`} />
        <path className="spread-spine" d={`M210 ${26 + lift(2)} V${208 + lift(3)}`} />
        {SPREAD_POINTS.map((info) => {
          const [x, y] = POSITIONS[info.index]!;
          const cy = y + lift(info.index);
          return (
            <g
              key={info.index}
              role="button"
              tabIndex={0}
              aria-pressed={selected === info.index}
              aria-label={`Точка ${info.number}: ${info.name}, ${fmt(map.heights[info.index] ?? 0)} мм`}
              className="spread-point"
              onClick={() => setSelected(info.index)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(info.index); } }}
            >
              <circle className="spread-hit" cx={x} cy={cy + 4} r="22" />
              <Cube x={x} y={cy} active={selected === info.index} label={String(info.number)} delay={info.index * 0.3} />
              <text className="spread-value" x={x} y={cy + 32} textAnchor="middle">{fmt(map.heights[info.index] ?? 0)} мм</text>
            </g>
          );
        })}
      </svg>

      <div className="spread-editor" aria-live="polite">
        <strong>Точка {point.number} · {point.name}</strong>
        <div className="spread-stepper">
          {[-0.5, -0.1].map((step) => (
            <button key={step} type="button" className="oh-button" disabled={locked} onClick={() => setHeight(selected, (map.heights[selected] ?? 0) + step)}>{fmt(step)}</button>
          ))}
          <label className="spread-input">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min={-SPREAD_HEIGHT_LIMIT_MM}
              max={SPREAD_HEIGHT_LIMIT_MM}
              disabled={locked}
              aria-label={`Высота бумаги в точке ${point.number}, мм`}
              value={map.heights[selected] ?? 0}
              onChange={(event) => setHeight(selected, Number(event.target.value))}
            />
            <span>мм</span>
          </label>
          {[0.1, 0.5].map((step) => (
            <button key={step} type="button" className="oh-button" disabled={locked} onClick={() => setHeight(selected, (map.heights[selected] ?? 0) + step)}>{fmt(step)}</button>
          ))}
        </div>
        <small className="device-hint">«+» — бумага выше (ближе к перу), «−» — ниже. Ноль — высота, на которой настроено касание пера.</small>
        <div className="device-action-row spread-actions">
          <button type="button" className="oh-button" disabled={!canMove || busy} onClick={gotoPoint}
            title={canMove ? "Переместить перо над этой точкой листа" : "Подключите плоттер и задайте начало листа"}>Перейти в точку</button>
          <button type="button" className="oh-button" disabled={!canTouch || busy} onClick={touchPoint}
            title={canTouch ? "Опустить перо до заданной высоты" : "Нужны подключение, начало листа и сохранённое положение пера"}>Опустить здесь</button>
          <button type="button" className="oh-button" disabled={!canTouch || busy} onClick={liftPoint}>Поднять</button>
        </div>
        {notice && <p className="pen-calibration-notice" role="status">{notice}</p>}
      </div>

      <details className="device-subsection">
        <summary>Подъём пера над разворотом</summary>
        <label className="device-number">
          <span className="device-number-label">Запас над высокой страницей<small>добавляется к обычному подъёму · 0…3 мм</small></span>
          <span className="device-number-value">
            <input type="number" step="0.1" min="0" max="3" disabled={locked} value={map.highMargin} aria-label="Запас подъёма над высокой страницей, мм"
              onChange={(event) => update({ highMargin: Number(event.target.value) })} />
            <span className="device-unit">мм</span>
          </span>
        </label>
        <label className="device-number">
          <span className="device-number-label">Подъём над низкой страницей<small>от обычного · 30…100 %</small></span>
          <span className="device-number-value">
            <input type="number" step="5" min="30" max="100" disabled={locked} value={map.lowLiftPercent} aria-label="Подъём над низкой страницей, процент от обычного"
              onChange={(event) => update({ lowLiftPercent: Number(event.target.value) })} />
            <span className="device-unit">%</span>
          </span>
        </label>
        <button type="button" className="oh-button is-danger-outline" disabled={locked}
          onClick={() => { if (window.confirm("Сбросить все шесть высот и настройки подъёма?")) update({ ...DEFAULT_SPREAD_HEIGHT }); }}>
          Сбросить карту высот
        </button>
      </details>
    </section>
  );
}
