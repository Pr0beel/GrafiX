import { useEffect, useState } from "react";
import { Select } from "../components/ui/Select";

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

/** Theme picker; the native menus and this control stay in sync through openhand:appearance. */
export default function AppearanceControl() {
  const [value, setValue] = useState<Appearance>(readAppearance);
  useEffect(() => {
    const sync = (event: Event) => {
      const next = (event as CustomEvent).detail;
      setValue(next === "light" || next === "dark" ? next : "system");
    };
    window.addEventListener("openhand:appearance", sync);
    return () => window.removeEventListener("openhand:appearance", sync);
  }, []);
  return (
    <Select
      className="appearance-control"
      aria-label="Оформление интерфейса"
      title="Оформление интерфейса"
      value={value}
      onChange={(event) => {
        const next = event.target.value;
        const appearance: Appearance = next === "light" || next === "dark" ? next : "system";
        setValue(appearance);
        chooseAppearance(appearance);
      }}
    >
      {OPTIONS.map(([key, text]) => (
        <option key={key} value={key}>{text}</option>
      ))}
    </Select>
  );
}
