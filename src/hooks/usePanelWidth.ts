import { useState } from "react";
export default function usePanelWidth(key: string, fallback = 320, min = 260, max = 600) {
  const [width, setWidth] = useState(() => {
    try { const value = Number(localStorage.getItem(key)); return value >= min && value <= max ? value : fallback; } catch { return fallback; }
  });
  return [width, (value: number) => {
    setWidth(value);
    try { localStorage.setItem(key, String(value)); } catch { /* Optional preference. */ }
  }] as const;
}
