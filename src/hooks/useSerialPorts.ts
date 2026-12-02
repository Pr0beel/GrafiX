import { useCallback, useEffect, useRef, useState } from "react";

export interface SerialPortInfo {
  path: string;
  name: string;
}

/** Работает ли приложение внутри нативной оболочки OpenHand (Windows/macOS). */
export const isNativeShell = () => typeof window !== "undefined" && Boolean(window.__openhandNativePlatform);

/**
 * Список последовательных портов от нативной оболочки. В браузере список пуст:
 * там порт выбирается встроенным окном браузера (Web Serial).
 */
export function useSerialPorts(enabled: boolean) {
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const list = typeof window !== "undefined" ? window.__openhandListPorts : undefined;
    if (!list) return;
    setLoading(true);
    try {
      const result = await list();
      if (!alive.current) return;
      setPorts(Array.isArray(result?.ports) ? result.ports : []);
      setError("");
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (!enabled || !isNativeShell()) return undefined;
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 4000);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [enabled, refresh]);

  return { ports, loading, error, refresh };
}
