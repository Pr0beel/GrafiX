import { useRef, useState, type CSSProperties, type ReactNode } from "react";

export type HintKind = "centerGap" | "separate" | "wave" | "slant" | "axes" | "speed";

const TEXT: Record<HintKind, string> = {
  centerGap: "Пустая полоса по сгибу: перо перелетает её поднятым.",
  separate: "Буквы пишутся без соединительных линий.",
  wave: "Базовая линия строки слегка плавает вверх и вниз.",
  slant: "Все буквы наклоняются на заданный угол.",
  axes: "Инверсия меняет направление оси, обмен — X и Y местами.",
  speed: "Перелёт с поднятым пером быстрее, чем письмо.",
};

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
      return (<><path d="M20 50 V12 M40 50 V12 M60 50 V12" className="ph-ghost" /><path d="M20 50 L30 12 M40 50 L50 12 M60 50 L70 12" className="ph-line" /></>);
    case "axes":
      return (<><path d="M20 50 H100 M20 50 V8" className="ph-ghost" /><path d="M20 50 L96 50 M90 44 L96 50 L90 56" className="ph-line" /><path d="M20 50 L20 12 M14 18 L20 12 L26 18" className="ph-line ph-alt" /></>);
    case "speed":
      return (<><path d="M8 40 H50" className="ph-line" /><path d="M50 40 L110 20" className="ph-line ph-dash" /></>);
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
    <div className="param-hint" ref={ref} onMouseEnter={place} onFocus={place}>
      {children}
      <div className="param-hint-pop" role="tooltip" style={style}>
        <svg viewBox="0 0 120 60" aria-hidden="true"><Scheme kind={kind} /></svg>
        <span>{TEXT[kind]}</span>
      </div>
    </div>
  );
}
