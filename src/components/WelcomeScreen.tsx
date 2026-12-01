import { useEffect, useState } from "react";
import PlotterStatusButton from "./shell/PlotterStatusButton";

const SKIP_KEY = "openhand.skipWelcome";
const FADE_MS = 170;

export function readSkipWelcome(): boolean {
  try { return localStorage.getItem(SKIP_KEY) === "1"; } catch { return false; }
}

const build = typeof __OPENHAND_BUILD__ === "undefined"
  ? { revision: "dev" } : __OPENHAND_BUILD__;

function Logo() {
  return <img className="welcome-logo" src={`${import.meta.env.BASE_URL}app-icon.png`} alt="OpenHand" width={72} height={72} draggable={false} />;
}

/** Стартовый экран: показывается поверх рабочей области, не затрагивая состояние документа. */
export default function WelcomeScreen({
  open,
  hasDocument,
  plotterWorkspace,
  plotterStatus,
  onStart,
  onOpenFile,
  onWorkshop,
  onDevice,
}: {
  open: boolean;
  hasDocument: boolean;
  plotterWorkspace: any;
  plotterStatus: string;
  onStart: () => void;
  onOpenFile: () => void;
  onWorkshop: () => void;
  onDevice: () => void;
}) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [skip, setSkip] = useState(readSkipWelcome);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!mounted) return null;

  const toggleSkip = (value: boolean) => {
    setSkip(value);
    try { localStorage.setItem(SKIP_KEY, value ? "1" : "0"); } catch { /* необязательная настройка */ }
  };

  return (
    <div className={`welcome${visible ? " is-visible" : ""}`} role="dialog" aria-label="Стартовый экран OpenHand">
      <div className="welcome-center">
        <Logo />
        <h1 className="welcome-title">OpenHand</h1>
        <p className="welcome-tagline">Умный плоттер и живые конспекты</p>
        <button type="button" className="welcome-primary" onClick={onStart} autoFocus>
          {hasDocument ? "Продолжить" : "Начать"}
        </button>
        <div className="welcome-quick">
          <button type="button" onClick={onOpenFile}>Открыть файл</button>
          <button type="button" onClick={onWorkshop}>Мастерская</button>
          <button type="button" onClick={onDevice}>Плоттер</button>
        </div>
      </div>
      <footer className="welcome-footer">
        <div className="welcome-footer-left">
          <span className="welcome-version">v1.0 · {String(build.revision).slice(0, 7)}</span>
          <label className="welcome-skip">
            <input type="checkbox" checked={skip} onChange={(event) => toggleSkip(event.target.checked)} />
            Сразу открывать редактор
          </label>
        </div>
        <PlotterStatusButton workspace={plotterWorkspace} status={plotterStatus} placement="up" />
      </footer>
    </div>
  );
}
