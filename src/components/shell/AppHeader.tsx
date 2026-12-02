import type { ReactNode } from "react";
import MenuButton, { type MenuItem } from "./MenuButton";
import EmergencyStopButton from "../plotter/EmergencyStopButton";
import PlotterStatusButton from "./PlotterStatusButton";

const WORKSPACES = [
  ["document", "Документ"],
  ["workshop", "Мастерская"],
  ["device", "Плоттер"],
] as const;

/** The one place that shows the workspace, the plotter state and the main action. */
export default function AppHeader({
  workspaceMode,
  locked,
  plotterStatus,
  onStop,
  setToolbarHost,
  actions,
  menuItems = [],
  plotterWorkspace,
  onBrandClick,
}: {
  workspaceMode: string;
  locked: boolean;
  plotterStatus: string;
  onStop: () => unknown;
  setToolbarHost: (element: HTMLDivElement | null) => void;
  actions?: ReactNode;
  menuItems?: MenuItem[];
  plotterWorkspace?: any;
  onBrandClick?: () => void;
}) {
  return (
    <header className="oh-header">
      <button type="button" className="oh-brand oh-brand-button" onClick={onBrandClick} title="Стартовый экран">
        <img src={`${import.meta.env.BASE_URL}app-icon.png`} alt="" width={20} height={20} draggable={false} />
        <span>OpenHand</span>
      </button>
      <MenuButton label="Меню" className="is-quiet" items={menuItems} />
      <nav className="oh-segmented" aria-label="Рабочее пространство">
        {WORKSPACES.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={workspaceMode === mode}
            disabled={locked && workspaceMode !== mode}
            onClick={() =>
              window.dispatchEvent(new CustomEvent("openhand:workspace", { detail: mode }))
            }
          >
            {label}
          </button>
        ))}
      </nav>
      <div ref={setToolbarHost} className="oh-header-host" />
      {actions && <div className="oh-header-actions">{actions}</div>}
      {actions && <span className="oh-divider oh-header-divider" aria-hidden="true" />}
      {plotterStatus && plotterStatus !== "disconnected" && <EmergencyStopButton onStop={onStop} />}
      <PlotterStatusButton workspace={plotterWorkspace} status={plotterStatus} locked={locked} />
    </header>
  );
}
