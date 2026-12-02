import { useRef, useState, type CSSProperties, type ReactNode } from "react";

export type HintKind =
  | "centerGap" | "separate" | "wave" | "slant" | "axes" | "speed"
  | "width" | "rhythm" | "variants" | "connect" | "indent" | "paragraphGap" | "wordSpace" | "spacing"
  | "coherence" | "endCompress" | "fit" | "ascender" | "descender" | "life"
  | "penWidth" | "inkVariation" | "pressure" | "strike" | "fatigue" | "mix";

const TEXT: Record<HintKind, string> = {
  centerGap: "Пустая полоса по сгибу: перо перелетает её поднятым.",
  separate: "Буквы пишутся без соединительных линий.",
  wave: "Базовая линия строки слегка плавает вверх и вниз.",
  slant: "Все буквы наклоняются на заданный угол.",
  axes: "Инверсия меняет направление оси, обмен — X и Y местами.",
  speed: "Перелёт с поднятым пером быстрее, чем письмо.",
  width: "Буквы становятся уже или шире, высота не меняется.",
  rhythm: "Каждая буква чуть смещается и меняет высоту — как у живой руки.",
  variants: "Одна и та же буква каждый раз получается с немного другой формой.",
  connect: "Соседние буквы чаще соединяются общим росчерком.",
  indent: "Первая строка абзаца начинается правее остальных.",
  paragraphGap: "Между абзацами добавляется свободное место.",
  wordSpace: "Слова раздвигаются или сближаются.",
  spacing: "Промежутки между словами перестают быть одинаковыми.",
  coherence: "Буквы внутри слова держат общий наклон и размер.",
  endCompress: "К концу длинного слова буквы плавно сужаются.",
  fit: "Строка слегка сжимается, чтобы слово поместилось без переноса.",
  ascender: "Верхние петли и выносные элементы становятся выше или ниже.",
  descender: "Нижние хвосты букв становятся длиннее или короче.",
  life: "Строки начинаются не ровно и слегка уходят вверх или вниз.",
  penWidth: "Линия на экране и в PDF становится толще или тоньше.",
  inkVariation: "Толщина линии плавно меняется внутри штриха.",
  pressure: "Нажим пера слегка меняется от штриха к штриху.",
  strike: "Иногда слово зачёркивается и переписывается.",
  fatigue: "К концу страницы почерк становится небрежнее.",
  mix: "Буквы поочерёдно пишутся разными шрифтами пула.",
};

/** Подсказка для настройки по её подписи — чтобы каждый параметр почерка получил анимированную схему. */
export const HINT_BY_LABEL: Record<string, HintKind> = {
  "Наклон": "slant",
  "Ширина букв": "width",
  "Волна строки": "wave",
  "Неровность": "rhythm",
  "Автоварианты формы букв": "variants",
  "Связность": "connect",
  "Красная строка": "indent",
  "Интервал после абзаца": "paragraphGap",
  "Пробел между словами": "wordSpace",
  "Неравномерность пробелов": "spacing",
  "Согласованность букв слова": "coherence",
  "Сжатие окончания слова": "endCompress",
  "Вместить слово в строку": "fit",
  "Верхние петли": "ascender",
  "Нижние хвосты": "descender",
  "Живые строки": "life",
  "Толщина линии": "penWidth",
  "Колебание толщины": "inkVariation",
  "Изменение давления": "pressure",
  "Частота зачёркиваний": "strike",
  "Выраженность изменения": "fatigue",
  "Смешивание шрифтов": "mix",
};

type Vars = CSSProperties & Record<string, string | number>;
const rot = (x: number, deg: number, delay = 0): Vars => ({ "--ox": `${x}px`, "--r": `${deg}deg`, animationDelay: `${delay}s` });
const scale = (ox: number, oy: number, value: number, delay = 0): Vars => ({ "--ox": `${ox}px`, "--oy": `${oy}px`, "--s": value, animationDelay: `${delay}s` });
const shiftX = (dx: number, delay = 0): Vars => ({ "--dx": `${dx}px`, animationDelay: `${delay}s` });
const shiftY = (dy: number, delay = 0): Vars => ({ "--dy": `${dy}px`, animationDelay: `${delay}s` });
const delay = (value: number): CSSProperties => ({ animationDelay: `${value}s` });

function Scheme({ kind }: { kind: HintKind }) {
  switch (kind) {
    case "centerGap":
      return (<><rect x="4" y="4" width="112" height="52" rx="3" className="ph-paper" /><rect x="52" y="4" width="16" height="52" className="ph-gap" />
        <path d="M10 22 H48 M72 22 H110 M10 36 H48 M72 36 H110" className="ph-line" /></>);
    case "separate":
      return (<><path d="M10 40 q8 -26 14 0 M30 40 q8 -26 14 0 M50 40 q8 -26 14 0" className="ph-line" />
        <path d="M70 40 q6 -26 12 0 q6 -26 12 0 q6 -26 12 0" className="ph-line ph-alt" /></>);
    case "wave":
      return <path d="M6 32 C 24 16, 40 48, 60 32 S 96 16, 114 32" className="ph-line ph-anim-wave" />;
    case "slant":
      return (<><path d="M20 50 V12 M45 50 V12 M70 50 V12 M95 50 V12" className="ph-ghost" />
        <g className="ph-a ph-a-skew"><path d="M20 50 V12 M45 50 V12 M70 50 V12 M95 50 V12" className="ph-line" /></g></>);
    case "axes":
      return (<><path d="M20 50 H100 M20 50 V8" className="ph-ghost" /><path d="M20 50 L96 50 M90 44 L96 50 L90 56" className="ph-line" /><path d="M20 50 L20 12 M14 18 L20 12 L26 18" className="ph-line ph-alt" /></>);
    case "speed":
      return (<><path d="M8 40 H50" className="ph-line" /><path d="M50 40 L110 20" className="ph-line ph-dash" /></>);
    case "width":
      return (<g className="ph-a ph-a-sx" style={scale(60, 32, 1.35)}>
        <ellipse cx="28" cy="32" rx="11" ry="15" className="ph-line" /><ellipse cx="60" cy="32" rx="11" ry="15" className="ph-line" /><ellipse cx="92" cy="32" rx="11" ry="15" className="ph-line" /></g>);
    case "rhythm":
      return (<><path d="M8 50 H112" className="ph-ghost" />
        <g className="ph-a ph-a-ty" style={shiftY(-4)}><path d="M20 50 V16" className="ph-line" /></g>
        <g className="ph-a ph-a-ty" style={shiftY(5, 0.5)}><path d="M42 50 V22" className="ph-line" /></g>
        <g className="ph-a ph-a-ty" style={shiftY(-3, 1)}><path d="M64 50 V14" className="ph-line" /></g>
        <g className="ph-a ph-a-ty" style={shiftY(4, 1.5)}><path d="M86 50 V20" className="ph-line" /></g></>);
    case "variants":
      return (<g transform="translate(60 30) scale(2.2)">
        <path d="M0 0 c-7 -1 -10 9 -2 10 c6 1 9 -7 2 -10 M2 -4 v14" className="ph-line ph-a ph-a-fade" style={delay(0)} />
        <path d="M0 0 c-8 -3 -11 7 -2 9 c5 1 9 -6 2 -9 M2 -5 c1 5 1 9 0 14" className="ph-line ph-a ph-a-fade" style={delay(1)} />
        <path d="M0 -1 c-6 -2 -10 8 -2 10 c7 1 8 -7 2 -10 M3 -3 v12" className="ph-line ph-a ph-a-fade" style={delay(2)} /></g>);
    case "connect":
      return (<><path d="M14 40 q6 -26 12 0 M46 40 q6 -26 12 0 M78 40 q6 -26 12 0" className="ph-line" />
        <path d="M26 40 q10 6 20 0 M58 40 q10 6 20 0" className="ph-line ph-alt ph-a ph-a-link" /></>);
    case "indent":
      return (<><path d="M10 28 H110 M10 42 H100" className="ph-line" />
        <g className="ph-a ph-a-tx" style={shiftX(14)}><path d="M10 14 H100" className="ph-line ph-alt" /></g></>);
    case "paragraphGap":
      return (<><path d="M10 10 H110 M10 22 H90" className="ph-line" />
        <g className="ph-a ph-a-ty" style={shiftY(10)}><path d="M10 34 H110 M10 46 H80" className="ph-line ph-alt" /></g></>);
    case "wordSpace":
      return (<><path d="M10 34 H38" className="ph-line" />
        <g className="ph-a ph-a-tx" style={shiftX(12)}><path d="M52 34 H78" className="ph-line ph-alt" /></g>
        <g className="ph-a ph-a-tx" style={shiftX(24)}><path d="M90 34 H100" className="ph-line" /></g></>);
    case "spacing":
      return (<><path d="M8 34 H30" className="ph-line" />
        <g className="ph-a ph-a-tx" style={shiftX(8)}><path d="M40 34 H62" className="ph-line ph-alt" /></g>
        <g className="ph-a ph-a-tx" style={shiftX(-6, 0.6)}><path d="M72 34 H94" className="ph-line" /></g>
        <g className="ph-a ph-a-tx" style={shiftX(8, 1.2)}><path d="M100 34 H108" className="ph-line ph-alt" /></g></>);
    case "coherence":
      return (<><path d="M8 50 H112" className="ph-ghost" />
        <g className="ph-a ph-a-rot" style={rot(25, -14)}><path d="M25 50 V14" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(50, 12, 0.2)}><path d="M50 50 V20" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(75, -9, 0.4)}><path d="M75 50 V12" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(100, 15, 0.6)}><path d="M100 50 V18" className="ph-line" /></g></>);
    case "endCompress":
      return (<><ellipse cx="18" cy="34" rx="10" ry="13" className="ph-line" /><ellipse cx="42" cy="34" rx="10" ry="13" className="ph-line" />
        <g className="ph-a ph-a-sx" style={scale(66, 34, 0.6)}><ellipse cx="66" cy="34" rx="10" ry="13" className="ph-line" /></g>
        <g className="ph-a ph-a-sx" style={scale(90, 34, 0.4)}><ellipse cx="90" cy="34" rx="10" ry="13" className="ph-line" /></g></>);
    case "fit":
      return (<><path d="M6 12 V52 M114 12 V52" className="ph-ghost" />
        <g className="ph-a ph-a-sx" style={scale(6, 34, 0.7)}>
          <path d="M10 34 q6 -22 12 0 q6 -22 12 0 M42 34 q6 -22 12 0 q6 -22 12 0 M74 34 q6 -22 12 0 q6 -22 12 0 q6 -22 8 0" className="ph-line" /></g></>);
    case "ascender":
      return (<><path d="M8 40 H112" className="ph-ghost" />
        <g className="ph-a ph-a-sy" style={scale(60, 40, 1.5)}><path d="M24 40 V14 M60 40 V14 M96 40 V14" className="ph-line" /></g>
        <path d="M18 40 h12 M54 40 h12 M90 40 h12" className="ph-line" /></>);
    case "descender":
      return (<><path d="M8 28 H112" className="ph-ghost" />
        <path d="M18 14 h12 M54 14 h12 M90 14 h12 M24 14 V28 M60 14 V28 M96 14 V28" className="ph-line" />
        <g className="ph-a ph-a-sy" style={scale(60, 28, 1.7)}><path d="M24 28 V40 M60 28 V40 M96 28 V40" className="ph-line ph-alt" /></g></>);
    case "life":
      return (<><g className="ph-a ph-a-tx" style={shiftX(8)}><path d="M10 14 H100" className="ph-line" /></g>
        <g className="ph-a ph-a-tx" style={shiftX(-6, 0.5)}><path d="M10 30 H104" className="ph-line" /></g>
        <g className="ph-a ph-a-tx" style={shiftX(10, 1)}><path d="M10 46 H96" className="ph-line" /></g></>);
    case "penWidth":
      return (<><path d="M10 20 H110" className="ph-line ph-a ph-a-sw" />
        <path d="M10 42 q25 -16 50 0 t50 0" className="ph-line ph-a ph-a-sw" style={delay(0.4)} /></>);
    case "inkVariation":
      return (<><path d="M8 32 q14 -16 28 0" className="ph-line ph-a ph-a-sw" /><path d="M36 32 q14 16 28 0" className="ph-line ph-a ph-a-sw" style={delay(0.5)} />
        <path d="M64 32 q14 -16 28 0" className="ph-line ph-a ph-a-sw" style={delay(1)} /><path d="M92 32 q10 12 20 0" className="ph-line ph-a ph-a-sw" style={delay(1.5)} /></>);
    case "pressure":
      return (<><path d="M8 50 H112" className="ph-ghost" />
        <circle cx="22" cy="32" r="5" className="ph-dot ph-a ph-a-pulse" /><circle cx="52" cy="32" r="5" className="ph-dot ph-a ph-a-pulse" style={delay(0.4)} />
        <circle cx="82" cy="32" r="5" className="ph-dot ph-a ph-a-pulse" style={delay(0.8)} /></>);
    case "strike":
      return (<><path d="M14 38 q6 -24 12 0 q6 -24 12 0 q6 -24 12 0" className="ph-line" />
        <path d="M10 28 L58 28" className="ph-line ph-alt ph-a ph-a-strike" /><path d="M76 38 q6 -24 12 0 q6 -24 12 0" className="ph-line" /></>);
    case "fatigue":
      return (<><path d="M8 50 H112" className="ph-ghost" />
        <g className="ph-a ph-a-rot" style={rot(22, 0)}><path d="M22 50 V16" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(46, 6, 0.1)}><path d="M46 50 V16" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(70, 12, 0.2)}><path d="M70 50 V18" className="ph-line" /></g>
        <g className="ph-a ph-a-rot" style={rot(94, 20, 0.3)}><path d="M94 50 V22" className="ph-line" /></g></>);
    case "mix":
      return (<><path d="M16 44 q8 -34 16 0" className="ph-line ph-a ph-a-fade" /><path d="M16 44 q5 -20 16 0" className="ph-line ph-alt ph-a ph-a-fade" style={delay(1.5)} />
        <path d="M50 44 q8 -34 16 0" className="ph-line ph-alt ph-a ph-a-fade" style={delay(0.75)} /><path d="M50 44 q5 -20 16 0" className="ph-line ph-a ph-a-fade" style={delay(2.25)} />
        <path d="M84 44 q8 -34 16 0" className="ph-line ph-a ph-a-fade" style={delay(0.4)} /><path d="M84 44 q5 -20 16 0" className="ph-line ph-alt ph-a ph-a-fade" style={delay(1.9)} /></>);
  }
}

const POP_WIDTH = 200;
const POP_HEIGHT = 120;

/**
 * Оборачивает настройку: при наведении или фокусе мини-схема открывается сбоку (к холсту листа)
 * и не заходит за границы окна, поэтому не перекрывает соседние ползунки.
 */
export default function ParamHint({ kind, children }: { kind: HintKind; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  const [open, setOpen] = useState(false);
  const place = () => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Панель настроек справа: схема уходит влево, на холст. Если слева нет места, открываем справа.
    let left = rect.left - POP_WIDTH - 14;
    if (left < 8) left = Math.min(vw - POP_WIDTH - 8, rect.right + 14);
    const top = Math.max(8, Math.min(vh - POP_HEIGHT - 8, rect.top + rect.height / 2 - POP_HEIGHT / 2));
    setStyle({ left, top, width: POP_WIDTH });
  };
  return (
    <div
      className="param-hint"
      ref={ref}
      // Схема живёт, пока курсор над настройкой: после ухода курсора она исчезает, даже если фокус остался на ползунке.
      // С клавиатуры (Tab) схема показывается по :focus-visible.
      onMouseEnter={() => { place(); setOpen(true); }}
      onMouseLeave={() => setOpen(false)}
      onFocus={(event) => {
        if (event.target instanceof Element && event.target.matches(":focus-visible")) { place(); setOpen(true); }
      }}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
    >
      {children}
      <div className={`param-hint-pop${open ? " is-open" : ""}`} role="tooltip" style={style} aria-hidden={!open}>
        <svg viewBox="0 0 120 60" aria-hidden="true"><Scheme kind={kind} /></svg>
        <span>{TEXT[kind]}</span>
      </div>
    </div>
  );
}
