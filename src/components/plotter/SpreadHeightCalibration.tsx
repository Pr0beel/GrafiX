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

/** Плавно приводит показанные значения к заданным — страницы и кубики «оседают» на новую высоту. */
function useTweened(target: number[]) {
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

type Pt = [number, number];
const SCALE = 7; // пикселей схемы на миллиметр высоты бумаги
const SERVO_MM_PER_PERCENT = 0.08; // для сервопривода высота на схеме условная: 100 % ≈ 8 мм
const BASE_Y = { top: 56, bottom: 206 };
const LEFT_X = 26, SPINE_X = 220, RIGHT_X = 414;
const BASE_THICKNESS = 20; // толщина стопки при нулевой высоте, пикселей
const LAYERS = 12;

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** Точка на четырёхугольнике страницы по долям (u — вправо, v — вниз). */
const onQuad = (q: [Pt, Pt, Pt, Pt], u: number, v: number): Pt => lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
const points = (q: Pt[]) => q.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const fmt = (value: number, unit: string) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("ru-RU", { minimumFractionDigits: unit === "%" ? 0 : 1, maximumFractionDigits: 2 })} ${unit}`;

function Cube({ x, y, active, label, delay }: { x: number; y: number; active: boolean; label: string; delay: number }) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} className={`spread-cube${active ? " is-active" : ""}`}>
      <g className="spread-cube-body" style={{ animationDelay: `${delay}s` }}>
        <path className="cube-left" d="M-11 -4 L0 2 L0 15 L-11 9 Z" />
        <path className="cube-right" d="M11 -4 L0 2 L0 15 L11 9 Z" />
        <path className="cube-top" d="M0 -10 L11 -4 L0 2 L-11 -4 Z" />
        <text className="cube-number" x="0" y="-2.2" textAnchor="middle">{label}</text>
      </g>
    </g>
  );
}

/** Положения кубиков на листе, доли ширины и высоты своей страницы. */
const CUBE_UV: [number, number, "left" | "right" | "spine"][] = [
  [0.2, 0.2, "left"], [0.2, 0.8, "left"], [1, 0.2, "spine"], [1, 0.8, "spine"], [0.8, 0.2, "right"], [0.8, 0.8, "right"],
];

export default function SpreadHeightCalibration({ workspace }: { workspace: any }) {
  const { config, connected, running, calibrationActive, plotter } = workspace;
  const map: SpreadHeightConfig = normalizeSpreadHeight(config.spreadHeight ?? DEFAULT_SPREAD_HEIGHT);
  const axisPen = ["stepper", "estepper"].includes(config.penMode) && config.profile !== "ebb";
  const servoPen = config.penMode === "servo" && ["grbl", "marlin"].includes(config.profile);
  const kind: "axis" | "servo" | "none" = axisPen ? "axis" : servoPen ? "servo" : "none";
  const unit = kind === "servo" ? "%" : "мм";
  const values = kind === "servo" ? map.press : map.heights;
  const limit = kind === "servo" ? 100 : SPREAD_HEIGHT_LIMIT_MM;
  const lower = kind === "servo" ? 0 : -SPREAD_HEIGHT_LIMIT_MM;
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  // На схеме высота в миллиметрах; прижим сервопривода пересчитан в условные миллиметры.
  const visual = values.map((value) => (kind === "servo" ? value * SERVO_MM_PER_PERCENT : value));
  const shown = useTweened(visual);
  const point = SPREAD_POINTS[selected]!;
  const locked = kind === "none" || running || calibrationActive || plotter.operationBusy || plotter.status === "connecting";

  const update = (patch: Partial<SpreadHeightConfig>) => {
    if (locked) return;
    workspace.updateConfig("spreadHeight", normalizeSpreadHeight({ ...map, ...patch }));
  };
  const setValue = (index: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const next = [...values];
    next[index] = Math.max(lower, Math.min(limit, Math.round(value * 100) / 100));
    update(kind === "servo" ? { press: next } : { heights: next });
  };
  const steps = kind === "servo" ? { big: 10, small: 1 } : { big: 0.5, small: 0.1 };

  const upSign = Math.sign(automaticPenUpPosition(config) - config.zDown) || (config.zUpDirection === 1 ? 1 : -1);
  const baseLift = Math.abs(automaticPenUpPosition(config) - config.zDown);
  const servoValueAt = (percent: number) => Math.round(Number(config.penDown) + (Number(config.penUp) - Number(config.penDown)) * (percent / 100));
  const canMove = connected && kind !== "none" && !locked && !workspace.emergencyStopped && workspace.originConfirmed;
  const canTouch = canMove && (kind === "servo" || (workspace.penReferenceConfirmed && workspace.penSetupPosition !== null));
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
  const current = values[selected] ?? 0;
  const gotoPoint = () => run(
    () => workspace.moveToSheetPoint(point.u * Number(config.workAreaWidth), point.v * Number(config.workAreaHeight)),
    `Перо над точкой ${point.number}. Опустите его и подберите значение.`,
  );
  const touchPoint = () => run(
    () => kind === "servo"
      ? workspace.pen(false, servoValueAt(current))
      : workspace.pen(false, Number((config.zDown + upSign * current).toFixed(3))),
    kind === "servo"
      ? "Перо опущено на выбранную долю хода. Если оно давит бумагу, увеличьте процент."
      : "Перо опущено с учётом высоты точки. Если оно не касается бумаги или давит, поправьте значение.",
  );
  const liftPoint = () => run(
    () => kind === "servo"
      ? workspace.pen(true)
      : workspace.pen(true, Number((config.zDown + upSign * (current + baseLift)).toFixed(3))),
    "Перо поднято над точкой.",
  );

  // --- Схема: открытая тетрадь, две страницы, стопка листов (толщина) и обложка.
  const lift = (index: number) => (shown[index] ?? 0) * SCALE;
  const topLeft: [Pt, Pt, Pt, Pt] = [
    [LEFT_X, BASE_Y.top - lift(0)], [SPINE_X, BASE_Y.top - 6 - lift(2)], [SPINE_X, BASE_Y.bottom - 6 - lift(3)], [LEFT_X, BASE_Y.bottom - lift(1)],
  ];
  const topRight: [Pt, Pt, Pt, Pt] = [
    [SPINE_X, BASE_Y.top - 6 - lift(2)], [RIGHT_X, BASE_Y.top - lift(4)], [RIGHT_X, BASE_Y.bottom - lift(5)], [SPINE_X, BASE_Y.bottom - 6 - lift(3)],
  ];
  const floor = (q: [Pt, Pt, Pt, Pt]): [Pt, Pt, Pt, Pt] => q.map(([x], i) => [x, (i < 2 ? BASE_Y.top : BASE_Y.bottom) + BASE_THICKNESS - (x === SPINE_X ? 6 : 0)]) as [Pt, Pt, Pt, Pt];
  const floorLeft = floor(topLeft);
  const floorRight = floor(topRight);
  const slices = (top: [Pt, Pt, Pt, Pt], bottom: [Pt, Pt, Pt, Pt]) =>
    Array.from({ length: LAYERS }, (_, k) => {
      const t = k / LAYERS;
      return top.map((corner, i) => lerp(bottom[i]!, corner, t)) as Pt[];
    });
  const leftSlices = slices(topLeft, floorLeft);
  const rightSlices = slices(topRight, floorRight);
  const cover = (q: [Pt, Pt, Pt, Pt], side: "left" | "right"): Pt[] => {
    const grow = 7;
    return [
      [q[0][0] + (side === "left" ? -grow : 0), q[0][1] + grow],
      [q[1][0] + (side === "right" ? grow : 0), q[1][1] + grow],
      [q[2][0] + (side === "right" ? grow : 0), q[2][1] + grow + 5],
      [q[3][0] + (side === "left" ? -grow : 0), q[3][1] + grow + 5],
    ];
  };
  const ruleLines = (q: [Pt, Pt, Pt, Pt]) =>
    [0.16, 0.29, 0.42, 0.55, 0.68, 0.81, 0.94].map((v) => {
      const a = onQuad(q, 0.04, v), b = onQuad(q, 0.96, v);
      return `M${a[0].toFixed(1)} ${a[1].toFixed(1)} L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
    }).join(" ");
  const margin = (q: [Pt, Pt, Pt, Pt], u: number) => {
    const a = onQuad(q, u, 0.03), b = onQuad(q, u, 0.97);
    return `M${a[0].toFixed(1)} ${a[1].toFixed(1)} L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
  };
  const stitches = Array.from({ length: 9 }, (_, i) => {
    const v = 0.06 + i * 0.11;
    const a = onQuad(topLeft, 0.985, v), b = onQuad(topRight, 0.015, v);
    return `M${a[0].toFixed(1)} ${a[1].toFixed(1)} L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
  }).join(" ");
  const cubePosition = (index: number): Pt => {
    const [u, v, side] = CUBE_UV[index]!;
    const quad = side === "right" ? topRight : topLeft;
    const [x, y] = onQuad(quad, u, v);
    return [x, y - 4];
  };
  const thickness = (index: number) => Math.round((BASE_THICKNESS + lift(index)) / SCALE * 10) / 10;
  const leftThickness = ((thickness(0) + thickness(1)) / 2).toFixed(1);
  const rightThickness = ((thickness(4) + thickness(5)) / 2).toFixed(1);

  const note = kind === "none"
    ? "Карта работает с шаговым пером Z/E и с сервоприводом (GRBL, Marlin). Для EBB и лазера она недоступна."
    : null;

  return (
    <section className="device-card spread-calibration" id="device-spread" aria-labelledby="device-spread-title">
      <div className="device-card-head">
        <h2 id="device-spread-title">Тетрадь-разворот · 6 точек</h2>
        <span className={`device-status-pill${map.enabled && kind !== "none" ? " is-on" : ""}`}>{map.enabled && kind !== "none" ? "Включена" : "Выключена"}</span>
      </div>
      <p className="device-hint">
        {kind === "servo"
          ? "У открытой тетради страницы лежат на разной высоте. Для сервопривода задайте прижим: перо опускается не до упора, а до выбранной доли хода. На высокой странице поставьте больше, чтобы перо не продавило бумагу, на низкой — меньше. Над низкой страницей подъём короче и письмо быстрее."
          : "У открытой тетради левая и правая страницы лежат на разной высоте. Задайте высоту бумаги в каждой точке: перо будет опускаться ровно до неё, на высокой странице подниматься с запасом, а на низкой — меньше и быстрее."}
      </p>
      {note && <p className="plotter-warning">{note}</p>}
      <Toggle
        checked={map.enabled && kind !== "none"}
        onChange={(value) => update({ enabled: value })}
        label="Учитывать страницы разворота при записи"
      />
      <div className="spread-controls">
        <div className="oh-segmented" role="group" aria-label="Способ учёта высоты">
          <button type="button" aria-pressed={map.mode === "smooth"} disabled={locked} onClick={() => update({ mode: "smooth" })}>Плавно по развороту</button>
          <button type="button" aria-pressed={map.mode === "pages"} disabled={locked} onClick={() => update({ mode: "pages" })}>По страницам</button>
        </div>
      </div>

      <svg className="spread-figure" viewBox="0 0 440 290" role="group" aria-label="Открытая тетрадь: две страницы и шесть точек">
        {/* Обложка и тень под ней */}
        <polygon className="spread-cover" points={points(cover(floorLeft, "left"))} />
        <polygon className="spread-cover" points={points(cover(floorRight, "right"))} />
        {/* Стопка листов: слои между обложкой и верхним листом */}
        <g className="spread-stack spread-stack-left">
          {leftSlices.map((slice, k) => (
            <polygon key={k} points={points(slice)} className={k % 2 ? "spread-layer is-alt" : "spread-layer"} />
          ))}
        </g>
        <g className="spread-stack spread-stack-right">
          {rightSlices.map((slice, k) => (
            <polygon key={k} points={points(slice)} className={k % 2 ? "spread-layer is-alt" : "spread-layer"} />
          ))}
        </g>
        {/* Верхние листы */}
        <polygon className="spread-page spread-page-left" points={points(topLeft)} />
        <polygon className="spread-page spread-page-right" points={points(topRight)} />
        <path className="spread-rules" d={`${ruleLines(topLeft)} ${ruleLines(topRight)}`} />
        <path className="spread-margin" d={`${margin(topLeft, 0.1)} ${margin(topRight, 0.9)}`} />
        <path className="spread-stitches" d={stitches} />
        <path className="spread-spine" d={`M${SPINE_X} ${topLeft[1]![1].toFixed(1)} V${topLeft[2]![1].toFixed(1)}`} />
        <text className="spread-label" x={(LEFT_X + SPINE_X) / 2} y="262" textAnchor="middle">Левая страница · толщина {leftThickness} мм</text>
        <text className="spread-label" x={(SPINE_X + RIGHT_X) / 2} y="262" textAnchor="middle">Правая страница · толщина {rightThickness} мм</text>
        {SPREAD_POINTS.map((info) => {
          const [x, y] = cubePosition(info.index);
          return (
            <g
              key={info.index}
              role="button"
              tabIndex={0}
              aria-pressed={selected === info.index}
              aria-label={`Точка ${info.number}: ${info.name}, ${fmt(values[info.index] ?? 0, unit)}`}
              className="spread-point"
              onClick={() => setSelected(info.index)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(info.index); } }}
            >
              <circle className="spread-hit" cx={x} cy={y + 4} r="22" />
              <Cube x={x} y={y} active={selected === info.index} label={String(info.number)} delay={info.index * 0.3} />
              <text className="spread-value" x={x} y={y + 32} textAnchor="middle">{fmt(values[info.index] ?? 0, unit)}</text>
            </g>
          );
        })}
      </svg>

      <div className="spread-editor" aria-live="polite">
        <strong>Точка {point.number} · {point.name}</strong>
        <div className="spread-stepper">
          {[-steps.big, -steps.small].map((step) => (
            <button key={step} type="button" className="oh-button" disabled={locked} onClick={() => setValue(selected, current + step)}>{fmt(step, unit)}</button>
          ))}
          <label className="spread-input">
            <input
              type="number"
              inputMode="decimal"
              step={steps.small}
              min={lower}
              max={limit}
              disabled={locked}
              aria-label={`${kind === "servo" ? "Прижим" : "Высота бумаги"} в точке ${point.number}, ${unit}`}
              value={current}
              onChange={(event) => setValue(selected, Number(event.target.value))}
            />
            <span>{unit}</span>
          </label>
          {[steps.small, steps.big].map((step) => (
            <button key={step} type="button" className="oh-button" disabled={locked} onClick={() => setValue(selected, current + step)}>{fmt(step, unit)}</button>
          ))}
        </div>
        <small className="device-hint">
          {kind === "servo"
            ? "0 % — перо опущено полностью, 100 % — поднято. Значение между ними — лёгкое прижатие: чем выше бумага, тем больше процент."
            : "«+» — бумага выше (ближе к перу), «−» — ниже. Ноль — высота, на которой настроено касание пера."}
        </small>
        <div className="device-action-row spread-actions">
          <button type="button" className="oh-button" disabled={!canMove || busy} onClick={gotoPoint}
            title={canMove ? "Переместить перо над этой точкой листа" : "Подключите плоттер и задайте начало листа"}>Перейти в точку</button>
          <button type="button" className="oh-button" disabled={!canTouch || busy} onClick={touchPoint}
            title={canTouch ? "Опустить перо на заданное значение" : "Нужны подключение, начало листа и сохранённое положение пера"}>Опустить здесь</button>
          <button type="button" className="oh-button" disabled={!canTouch || busy} onClick={liftPoint}>Поднять</button>
        </div>
        {notice && <p className="pen-calibration-notice" role="status">{notice}</p>}
      </div>

      <details className="device-subsection">
        <summary>Подъём пера над разворотом</summary>
        {kind !== "servo" && (
          <label className="device-number">
            <span className="device-number-label">Запас над высокой страницей<small>добавляется к обычному подъёму · 0…3 мм</small></span>
            <span className="device-number-value">
              <input type="number" step="0.1" min="0" max="3" disabled={locked} value={map.highMargin} aria-label="Запас подъёма над высокой страницей, мм"
                onChange={(event) => update({ highMargin: Number(event.target.value) })} />
              <span className="device-unit">мм</span>
            </span>
          </label>
        )}
        <label className="device-number">
          <span className="device-number-label">Подъём над низкой страницей<small>от обычного · 30…100 %</small></span>
          <span className="device-number-value">
            <input type="number" step="5" min="30" max="100" disabled={locked} value={map.lowLiftPercent} aria-label="Подъём над низкой страницей, процент от обычного"
              onChange={(event) => update({ lowLiftPercent: Number(event.target.value) })} />
            <span className="device-unit">%</span>
          </span>
        </label>
        <button type="button" className="oh-button is-danger-outline" disabled={locked}
          onClick={() => { if (window.confirm("Сбросить все шесть значений и настройки подъёма?")) update({ ...DEFAULT_SPREAD_HEIGHT }); }}>
          Сбросить карту
        </button>
      </details>
    </section>
  );
}
