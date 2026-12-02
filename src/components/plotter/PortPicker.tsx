import { useEffect } from "react";
import { Select } from "../ui/Select";
import Icon from "../Icon";
import { isNativeShell, useSerialPorts } from "../../hooks/useSerialPorts";

/**
 * Выбор COM-порта прямо в интерфейсе приложения (вместо системного окна).
 * Показывается только в нативной оболочке и только для USB/Bluetooth-подключения.
 */
export default function PortPicker({ workspace, compact = false }: { workspace: any; compact?: boolean }) {
  const { config, connected, plotter } = workspace;
  const active = isNativeShell() && config.connectionType === "serial";
  const { ports, loading, error, refresh } = useSerialPorts(active);
  const disabled = connected || plotter.status === "connecting" || workspace.running;
  const value = String(config.serialPortPath || "");
  const known = ports.some((port) => port.path === value);

  // Первый доступный порт выбирается сам, если сохранённого нет в списке.
  useEffect(() => {
    if (!active || disabled || !ports.length) return;
    if (!value || !known) workspace.updateConfig("serialPortPath", ports[0].path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, disabled, ports, value, known]);

  if (!active) return null;
  return (
    <div className={`port-picker${compact ? " is-compact" : ""}`}>
      <span className="port-picker-label">COM-порт</span>
      <div className="port-picker-row">
        <Select
          aria-label="COM-порт плоттера"
          value={known ? value : ""}
          disabled={disabled || !ports.length}
          onChange={(event) => workspace.updateConfig("serialPortPath", event.target.value)}
        >
          {!ports.length && <option value="">{loading ? "Поиск портов…" : "Порты не найдены"}</option>}
          {ports.length > 0 && !known && <option value="" disabled>Выберите порт…</option>}
          {ports.map((port) => (
            <option key={port.path} value={port.path}>{port.path.startsWith("/dev/") ? `${port.name} · ${port.path}` : port.path}</option>
          ))}
        </Select>
        <button type="button" className="oh-icon-button" aria-label="Обновить список портов" title="Обновить список портов"
          disabled={loading} onClick={() => void refresh()}>
          <Icon name="reset" />
        </button>
      </div>
      {error ? <small className="port-picker-note is-error">{error}</small>
        : !ports.length && !loading ? <small className="port-picker-note">Подключите устройство по USB и нажмите «Обновить».</small> : null}
    </div>
  );
}
