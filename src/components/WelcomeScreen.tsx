import { useEffect, useState } from "react";
import type { RecentDoc } from "../lib/recentDocs";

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

function relativeTime(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return new Date(at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

/** Стартовый экран: показывается поверх рабочей области, не затрагивая состояние документа. */
export default function WelcomeScreen({
  open,
  lastTitle,
  recent,
  onStart,
  onNew,
  onOpenRecent,
  onOpenFile,
  onWorkshop,
  onDevice,
}: {
  open: boolean;
  /** Название последнего документа; пусто, если документа ещё нет. */
  lastTitle: string;
  recent: RecentDoc[];
  onStart: () => void;
  onNew: () => void;
  onOpenRecent: (doc: RecentDoc) => void;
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
          {lastTitle ? <>Продолжить<small>{lastTitle}</small></> : "Начать"}
        </button>
        <div className="welcome-quick">
          <button type="button" onClick={onNew}>Новый документ</button>
          <button type="button" onClick={onOpenFile}>Открыть файл</button>
          <button type="button" onClick={onWorkshop}>Мастерская</button>
          <button type="button" onClick={onDevice}>Плоттер</button>
        </div>
        {recent.length > 0 && (
          <section className="welcome-recent" aria-label="Недавние документы">
            <h2>Недавние</h2>
            <ul>
              {recent.map((doc) => (
                <li key={doc.id}>
                  <button type="button" onClick={() => onOpenRecent(doc)}>
                    <span>{doc.title}</span>
                    <small>{doc.mode === "tex" ? "LaTeX" : "Markdown"} · {relativeTime(doc.at)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <label className="welcome-skip">
          <input type="checkbox" checked={skip} onChange={(event) => toggleSkip(event.target.checked)} />
          Сразу открывать редактор
        </label>
      </div>
      <footer className="welcome-footer">
        <span className="welcome-version">v1.0 · {String(build.revision).slice(0, 7)}</span>
      </footer>
    </div>
  );
}
