import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";

export function readAppearance() {
  try {
    const value = localStorage.getItem("openhand.appearance");
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

const OPTIONS = [
  ["system", "Как в системе"],
  ["light", "Светлая тема"],
  ["dark", "Тёмная тема"],
] as const;

type Appearance = (typeof OPTIONS)[number][0];

function chooseAppearance(next: Appearance) {
  try {
    localStorage.setItem("openhand.appearance", next);
  } catch {
    /* session theme still applies */
  }
  window.dispatchEvent(new CustomEvent("openhand:appearance", { detail: next }));
}

/** Theme menu: the chosen variant is marked with a check, as in the native menus. */
export default function AppearanceControl() {
  const [value, setValue] = useState<Appearance>(readAppearance);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  useEffect(() => {
    const sync = (event: Event) => {
      const next = (event as CustomEvent).detail;
      setValue(next === "light" || next === "dark" ? next : "system");
    };
    window.addEventListener("openhand:appearance", sync);
    return () => window.removeEventListener("openhand:appearance", sync);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // Escape keeps propagating: it is also the plotter's emergency stop key.
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  const label = OPTIONS.find(([key]) => key === value)?.[1] || OPTIONS[0][1];
  return (
    <div className="oh-menu appearance-menu" ref={rootRef}>
      <button
        type="button"
        className="appearance-control"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Оформление интерфейса: ${label}`}
        title="Оформление интерфейса"
        onClick={() => setOpen((current) => !current)}
      >
        <span>{label}</span>
        <Icon name="chevron-down" className="oh-menu-caret" />
      </button>
      {open && (
        <div className="oh-menu-popup align-end appearance-popup" role="menu" id={menuId} aria-label="Оформление интерфейса">
          {OPTIONS.map(([key, text]) => (
            <button
              key={key}
              type="button"
              role="menuitemradio"
              aria-checked={key === value}
              className={key === value ? "is-checked" : ""}
              onClick={() => {
                setOpen(false);
                setValue(key);
                chooseAppearance(key);
              }}
            >
              <Icon name="check" className="oh-menu-check" />
              <span>{text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
