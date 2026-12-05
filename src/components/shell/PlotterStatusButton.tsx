import { useEffect, useRef, useState, type CSSProperties } from "react";
import { emitPlotterMotion } from "../plotter/motionEvents";
import PortPicker from "../plotter/PortPicker";
import { isNativeShell } from "../../hooks/useSerialPorts";

const STATUS_LABELS: Record<string, string> = {
  disconnected: "Плоттер не подключён",
  connecting: "Подключение…",
  connected: "Готов",
  running: "Пишет…",
  paused: "Пауза",
  "waiting-paper": "Смените лист",
};

const TRANSPORT: Record<string, string> = { serial: "USB / Bluetooth", network: "Wi‑Fi / TCP", virtual: "Виртуальный" };

/** Кнопка-индикатор состояния плоттера в шапке с поповером быстрого подключения. */
export default function PlotterStatusButton({ workspace, status, locked, placement = "down" }: { workspace?: any; status: string; locked?: boolean; placement?: "down" | "up" }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const key = status || "disconnected";
  const connectedLike = ["connected", "running", "paused", "waiting-paper"].includes(key);
  const config = workspace?.config;
  const firmware = config?.profile ? String(config.profile).toUpperCase() : "";
  const label = connectedLike
    ? `${firmware || "Плоттер"} · ${STATUS_LABELS[key]}`
    : STATUS_LABELS[key] || STATUS_LABELS.disconnected;

  useEffect(() => {
    if (!open) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const left = Math.max(8, Math.min(window.innerWidth - 328, rect.left));
      setStyle(placement === "up" ? { bottom: window.innerHeight - rect.top + 8, left } : { top: rect.bottom + 8, left });
    }
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      // Списки внутри окна (например, выбор COM-порта) рисуются поверх страницы: клик по ним не закрывает окно.
      if (target instanceof Element && target.closest(".oh-select-menu")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, placement]);

  const busy = !workspace || workspace.running || workspace.plotter?.operationBusy || workspace.emergencyStopped;
  const pen = (up: boolean) => {
    emitPlotterMotion({ type: "pen", down: !up });
    if (workspace?.connected) void workspace.pen(up);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`oh-status oh-status-button is-${key}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Подключение плоттера"
        onClick={() => setOpen((value) => !value)}
      >
        <i aria-hidden="true" />
        <span className="oh-status-text">{label}</span>
      </button>
      {open && workspace && (
        <div ref={popRef} className="oh-status-pop" style={style} role="dialog" aria-label="Быстрое подключение плоттера">
          <dl className="oh-status-pop-info">
            <dt>Состояние</dt><dd>{STATUS_LABELS[key] || STATUS_LABELS.disconnected}</dd>
            <dt>Прошивка</dt><dd>{firmware || "—"}</dd>
            <dt>Подключение</dt><dd>{TRANSPORT[config?.connectionType] || "—"}</dd>
          </dl>
          {!workspace.connected && key !== "connecting" && <PortPicker workspace={workspace} compact />}
          <div className="oh-status-pop-row">
            {!workspace.connected ? (
              <button type="button" className="oh-button" disabled={locked || key === "connecting" || workspace.running ||
                (isNativeShell() && config?.connectionType === "serial" && !config?.serialPortPath)}
                onClick={() => { void workspace.connect(); }}>
                {config?.connectionType === "serial" && !isNativeShell() ? "Выбрать порт…" : "Подключить"}
              </button>
            ) : null}
            {(workspace.connected || key === "connecting") && (
              <button type="button" className="oh-button" onClick={() => { void workspace.forceDisconnect(); }}>Отключить</button>
            )}
          </div>
          <div className="oh-status-pop-row">
            <button type="button" className="oh-button" disabled={workspace.connected && busy} onClick={() => pen(true)}>Поднять перо</button>
            <button type="button" className="oh-button" disabled={workspace.connected && busy} onClick={() => pen(false)}>Опустить перо</button>
          </div>
          <button
            type="button"
            className="oh-link-button"
            onClick={() => {
              setOpen(false);
              window.dispatchEvent(new CustomEvent("openhand:workspace", { detail: "device" }));
            }}
          >
            Открыть управление плоттером
          </button>
        </div>
      )}
    </>
  );
}
