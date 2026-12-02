export type RecentMode = "markdown" | "tex";

export interface RecentDoc {
  id: string;
  title: string;
  mode: RecentMode;
  text: string;
  at: number;
}

const KEY = "openhand.recent-docs";
const MAX_RECENT = 5;
const MAX_TEXT = 400_000;

export function loadRecent(): RecentDoc[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item.id === "string" && typeof item.text === "string")
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/** Заголовок документа: имя файла, первая строка-заголовок или начало текста. */
export function titleFromText(text: string, fallback = "Без названия"): string {
  const line = text
    .split(/\r?\n/)
    .map((item) => item.replace(/^[#\s\\]+(section|chapter|title)?\{?/i, "").replace(/[}*_`]+$/g, "").trim())
    .find((item) => item.length > 0);
  if (!line) return fallback;
  return line.length > 44 ? `${line.slice(0, 43)}…` : line;
}

export function rememberDoc(title: string, mode: RecentMode, text: string): RecentDoc[] {
  if (!text.trim() || text.length > MAX_TEXT) return loadRecent();
  const id = `${mode}:${title}`;
  const next = [{ id, title, mode, text, at: Date.now() }, ...loadRecent().filter((item) => item.id !== id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* список недавних необязателен */
  }
  return next;
}
