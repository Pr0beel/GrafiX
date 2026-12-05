import { useEffect, useRef, useState } from "react";
import PlotterSettings from "./PlotterSettings";
import PlotterDiagnostics from "./PlotterDiagnostics";
import PenSetupPanel from "./PenSetupPanel";
import { emitPlotterMotion } from "./motionEvents";
import { MAX_REQUESTED_PEN_SPEED_MM_MIN } from "../../plotter/penLift";
import "../../styles/plotter-device.css";
import { Select } from "../../components/ui/Select";

function AutosaveBadge({ value }: { value: unknown }) {
  const key = JSON.stringify(value);
  const previous = useRef(key);
  const [state, setState] = useState<"saved" | "saving">("saved");
  useEffect(() => {
    if (previous.current === key) return undefined;
    previous.current = key;
    setState("saving");
    const timer = window.setTimeout(() => setState("saved"), 700);
    return () => window.clearTimeout(timer);
  }, [key]);
  return <span className={`device-autosave is-${state}`} role="status" aria-live="polite">{state === "saving" ? "Сохранение…" : "Сохранено"}</span>;
}

function NumberSetting({ label, value, onChange, min, max, disabled = false, onTest, testLabel, testDisabled, description, unit }: any) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const parsed = Number(draft.replace(",", "."));
  const valid = Boolean(draft.trim()) && Number.isFinite(parsed) && parsed >= min && parsed <= max;
  const commit = () => {
    if (!valid) return null;
    setDraft(String(parsed));
    if (parsed !== value) onChange(parsed);
    return parsed;
  };
  const field = <label className="device-number"><span className="device-number-label">{label}<small>{description ? `${description} · ` : ""}допустимо {min}…{max}{unit ? ` ${unit}` : ""}</small></span>
    <span className="device-number-value"><input type="text" inputMode="decimal" aria-label={label} aria-invalid={!valid}
      value={draft} disabled={disabled} onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /><span className="device-unit">{unit ?? "ед."}</span></span>
  </label>;
  return onTest ? <div className="device-position-row">
    {field}
    <button disabled={disabled || testDisabled || !valid} aria-label={testLabel} onClick={() => {
      const target = commit();
      if (target !== null) void onTest(target);
    }}>{testLabel}</button>
    {!valid && <small className="device-input-error" role="alert">Введите число от {min} до {max}.</small>}
  </div> : <>{field}{!valid && <small role="alert">Введите число от {min} до {max}.</small>}</>;
}

const SUBTABS = [
  ["control", "Управление"],
  ["params", "Параметры"],
  ["calibration", "Калибровка"],
] as const;
type SubTab = (typeof SUBTABS)[number][0];
function readSubTab(): SubTab {
  try {
    const value = sessionStorage.getItem("openhand.device-tab");
    return value === "params" || value === "calibration" ? value : "control";
  } catch {
    return "control";
  }
}

// Сервопривод EBB: сырые значения 7500–28000 показываются как 0–100 %.
const EBB_MIN = 7500;
const EBB_MAX = 28000;
const rawToPercent = (raw: number) => Math.max(0, Math.min(100, Math.round(((raw - EBB_MIN) / (EBB_MAX - EBB_MIN)) * 100)));
const percentToRaw = (percent: number) => Math.round(EBB_MIN + (Math.max(0, Math.min(100, percent)) / 100) * (EBB_MAX - EBB_MIN));

export default function PlotterDevicePage({ workspace }: { workspace: any }) {
  const { config, connected, running, calibrationActive, plotter } = workspace;
  const [busy, setBusy] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>(readSubTab);
  const chooseSubTab = (next: SubTab) => {
    setSubTab(next);
    try { sessionStorage.setItem("openhand.device-tab", next); } catch { /* optional */ }
  };
  const inFlight = useRef(false);
  const stepper = ["stepper", "estepper"].includes(config.penMode);
  const alarm = plotter.machineStatus?.state === "Alarm";
  const locked = busy || workspace.penSetupBusy || workspace.plotter.operationBusy || running || calibrationActive;
  const canMove = connected && !locked && !alarm && !workspace.emergencyStopped;
  const execute = async (action: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try { await action(); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const set = (key: string, value: number | string) => workspace.updateConfig(key, value);
  // GRBL clamps M3 S to $30 (max spindle speed): larger values all give the same PWM.
  const spindleMax = Number(plotter.controllerSettings?.[30]);
  const servoClamped = config.profile === "grbl" && config.penMode === "servo" && spindleMax > 0 &&
    (config.penUp > spindleMax || config.penDown > spindleMax);
  return <main className="device-page" aria-label="Общие настройки плоттера">
    <div className="device-layout">
    <div className="device-content">
    <div className="device-tabbar">
    <div className="oh-segmented device-subtabs" role="tablist" aria-label="Разделы плоттера">
      {SUBTABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={subTab === id} aria-pressed={subTab === id} onClick={() => chooseSubTab(id)}>{label}</button>)}
    </div>
    <AutosaveBadge value={config} />
    </div>
    {workspace.error && <p className="plotter-error" role="alert">{workspace.error}</p>}
    <div className="device-configuration settings-panel">
      <PlotterSettings workspace={workspace} tab={subTab} penControls={<section className="device-pen-card device-card" id="device-pen" aria-labelledby="device-pen-title">
        <h2 id="device-pen-title">Перо</h2>
        {stepper ? <PenSetupPanel workspace={workspace} execute={execute} disabled={locked} />
          : config.penMode === "laser" ? <p className="device-hint">В режиме лазера проверка пера недоступна.</p> : <>
          <p className="device-hint">Сохраните положения сервопривода. Проверка перемещает перо в выбранное положение.</p>
          {config.profile === "ebb" ? <>
            <NumberSetting label="Перо поднято" description="Перемещение над бумагой" unit="%" value={rawToPercent(config.penUp)}
              min={0} max={100} disabled={locked} onChange={(v: number) => set("penUp", percentToRaw(v))}
              testLabel="Проверить ↑" testDisabled={!canMove}
              onTest={(v: number) => { emitPlotterMotion({ type: "pen", down: false }); return execute(() => workspace.pen(true, percentToRaw(v))); }} />
            <NumberSetting label="Перо опущено" description="Положение для письма" unit="%" value={rawToPercent(config.penDown)}
              min={0} max={100} disabled={locked} onChange={(v: number) => set("penDown", percentToRaw(v))}
              testLabel="Проверить ↓" testDisabled={!canMove}
              onTest={(v: number) => { emitPlotterMotion({ type: "pen", down: true }); return execute(() => workspace.pen(false, percentToRaw(v))); }} />
            <details className="device-advanced-raw">
              <summary>Расширенные параметры сервопривода (сырые значения)</summary>
              <NumberSetting label="Перо поднято, ед." value={config.penUp} min={0} max={32767} disabled={locked} onChange={(v: number) => set("penUp", v)} />
              <NumberSetting label="Перо опущено, ед." value={config.penDown} min={0} max={32767} disabled={locked} onChange={(v: number) => set("penDown", v)} />
            </details>
          </> : <>
            <NumberSetting label="Перо поднято" description="Перемещение над бумагой" unit={config.profile === "marlin" ? "°" : "ед."} value={config.penUp}
              min={0} max={config.profile === "marlin" ? 180 : 32767}
              disabled={locked} onChange={(v: number) => set("penUp", v)}
              testLabel="Проверить ↑" testDisabled={!canMove}
              onTest={(v: number) => { emitPlotterMotion({ type: "pen", down: false }); return execute(() => workspace.pen(true, v)); }} />
            <NumberSetting label="Перо опущено" description="Положение для письма" unit={config.profile === "marlin" ? "°" : "ед."} value={config.penDown}
              min={0} max={config.profile === "marlin" ? 180 : 32767}
              disabled={locked} onChange={(v: number) => set("penDown", v)}
              testLabel="Проверить ↓" testDisabled={!canMove}
              onTest={(v: number) => { emitPlotterMotion({ type: "pen", down: true }); return execute(() => workspace.pen(false, v)); }} />
          </>}
          {config.penUp === config.penDown && <p className="plotter-warning" role="alert">
            Положения «поднято» и «опущено» совпадают: перо не будет подниматься между штрихами.
          </p>}
          {servoClamped && <p className="plotter-warning" role="alert">
            GRBL ограничивает значение S параметром $30 = {spindleMax}. Всё, что больше, даёт одинаковый сигнал,
            поэтому сервопривод не сдвинется. Задайте положения от 0 до {spindleMax}.
          </p>}
        </>}
        <div className="device-subsection device-advanced"><h3>Механизм и точная настройка</h3>
          <label className="device-number"><span>Механизм подъёма</span>
            <Select value={config.penMode} disabled={locked || config.profile === "ebb"} onChange={e => set("penMode", e.target.value)}>
              <option value="stepper">Шаговый двигатель · Z</option><option value="servo">Сервопривод</option>
              {config.profile === "marlin" && <option value="estepper">Шаговый двигатель · E</option>}
              {config.profile === "grbl" && <option value="laser">Лазер / PWM</option>}
            </Select>
          </label>
          {stepper && <>
            <label className="device-number"><span>Направление подъёма</span><Select value={config.zUpDirection} disabled={locked} onChange={e => set("zUpDirection", Number(e.target.value))}><option value={-1}>К уменьшению Z/E</option><option value={1}>К увеличению Z/E</option></Select></label>
            {config.profile === "grbl" && <p>Параметры удержания моторов в плате автоматически не меняются.</p>}
            <NumberSetting label="Скорость пера, мм/мин" description="Значения выше 3000 ускоряют подъём пера. Проверьте короткий ход: на высокой скорости возможны пропуски шагов." value={config.zSpeed} min={1} max={MAX_REQUESTED_PEN_SPEED_MM_MIN} disabled={locked} onChange={(v: number) => set("zSpeed", v)} />

          </>}
          {config.profile === "ebb" && <NumberSetting label="Шагов на миллиметр" value={config.mmToSteps} min={1} max={1000} disabled={locked} onChange={(v: number) => set("mmToSteps", v)} />}
          {config.penMode === "laser" && <NumberSetting label="Мощность S" value={config.laserPower} min={0} max={1000} disabled={locked} onChange={(v: number) => set("laserPower", v)} />}
        </div>
      </section>} />
      {subTab === "control" && <details className="device-card device-diagnostics-fold">
        <summary>Диагностика и версия · журнал команд</summary>
        <PlotterDiagnostics workspace={workspace} />
      </details>}
    </div>
    </div>
    </div>
  </main>;
}
