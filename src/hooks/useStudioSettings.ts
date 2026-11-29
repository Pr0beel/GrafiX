import { useCallback, useEffect, useRef, useState } from 'react';
import { loadStudioSettings, normalizeStudioSettings, saveStudioSettings, type StudioSettings } from '../lib/sheetSettingsStore';

/**
 * Настройки листа с автосохранением: изменение сразу меняет состояние (и превью),
 * запись в хранилище идёт с небольшой задержкой и дополнительно при закрытии страницы.
 */
export function useStudioSettings() {
  const [settings, setSettingsState] = useState<StudioSettings>(loadStudioSettings);
  const latest = useRef(settings);
  const changed = useRef(false);

  const setSettings = useCallback((next: StudioSettings) => {
    const normalized = normalizeStudioSettings(next);
    latest.current = normalized;
    changed.current = true;
    setSettingsState(normalized);
  }, []);

  useEffect(() => {
    if (!changed.current) return undefined;
    const timer = setTimeout(() => {
      saveStudioSettings(settings);
      changed.current = false;
    }, 400);
    return () => clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    const flush = () => {
      if (changed.current) saveStudioSettings(latest.current);
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  return [settings, setSettings] as const;
}
