/**
 * Смешивание нескольких GFont: буквы выбираются из начертаний всех шрифтов набора.
 * Основной шрифт остаётся «базовым» (его глиф и метрики), а доля начертаний остальных шрифтов
 * соответствует выбранной вероятности смешивания.
 */
export interface MixableFont {
  name: string;
  entries: Map<number, unknown>;
  has(codePoint: number): boolean;
  getGlyph(codePoint: number): Promise<any>;
  getForms?(codePoint: number): Promise<any[]>;
}

export function createMixedFont(primary: MixableFont, extras: MixableFont[], ratio: number): MixableFont {
  const share = Math.min(0.9, Math.max(0.05, ratio));
  const formCache = new Map<number, Promise<any[]>>();
  const build = async (codePoint: number) => {
    const own = primary.getForms ? await primary.getForms(codePoint) : [];
    const others = (
      await Promise.all(extras.map((font) => (font.getForms ? font.getForms(codePoint).catch(() => []) : Promise.resolve([]))))
    ).flat();
    if (!others.length) return own;
    if (!own.length) return others;
    // Чужие начертания помечаются долей замены: chooseForm сперва решает «свой или чужой», а уже потом выбирает форму.
    return [...own, ...others.map((form) => ({ ...form, mixShare: share }))];
  };
  return {
    name: primary.name,
    entries: primary.entries,
    has: (codePoint) => primary.has(codePoint) || extras.some((font) => font.has(codePoint)),
    getGlyph: async (codePoint) => {
      const glyph = await primary.getGlyph(codePoint);
      if (glyph) return glyph;
      for (const font of extras) {
        const other = await font.getGlyph(codePoint);
        if (other) return other;
      }
      return null;
    },
    getForms: (codePoint) => {
      let pending = formCache.get(codePoint);
      if (!pending) {
        pending = build(codePoint);
        formCache.set(codePoint, pending);
      }
      return pending;
    },
  };
}
