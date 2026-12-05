import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";

interface Option {
  value: string;
  label: ReactNode;
  disabled: boolean;
}

function collect(children: ReactNode, out: Option[] = []): Option[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as { value?: unknown; children?: ReactNode; disabled?: boolean };
    if (child.type === Fragment || child.type === "optgroup") {
      collect(props.children, out);
      return;
    }
    if (child.type === "option") {
      const label = props.children;
      const text = Array.isArray(label) ? label.join("") : label;
      out.push({
        value: props.value === undefined ? String(text ?? "") : String(props.value),
        label: Array.isArray(label) ? text : label,
        disabled: Boolean(props.disabled),
      });
    }
  });
  return out;
}

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & { children?: ReactNode };

/**
 * Drop-in replacement for <select>: same props and the same
 * onChange(event.target.value) contract, but with a themed menu,
 * hover highlight and keyboard control (arrows, Home/End, Enter, Esc, type-ahead).
 */
export function Select({ children, value, onChange, disabled, className, title, name, id, ...rest }: Props) {
  const options = useMemo(() => collect(children), [children]);
  const current = String(value ?? "");
  const selected = options.find((option) => option.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; maxHeight: number; up: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const typeahead = useRef({ text: "", at: 0 });
  const listId = useId();
  const ariaLabel = (rest as { "aria-label"?: string })["aria-label"];

  const place = () => {
    const el = triggerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 8;
    const above = box.top - 8;
    const up = below < 180 && above > below;
    setRect({
      left: box.left,
      top: up ? box.top - 4 : box.bottom + 4,
      width: Math.max(box.width, 140),
      maxHeight: Math.max(120, Math.min(320, up ? above : below)),
      up,
    });
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const reflow = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
      place();
    };
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("resize", reflow);
    window.addEventListener("scroll", reflow, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("resize", reflow);
      window.removeEventListener("scroll", reflow, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const openMenu = () => {
    if (disabled) return;
    const index = options.findIndex((option) => option.value === current);
    setActive(index >= 0 ? index : 0);
    setOpen(true);
  };

  const commit = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    triggerRef.current?.focus();
    if (option.value !== current && onChange) {
      const target = { value: option.value, name: name ?? "" };
      onChange({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
    }
  };

  const step = (from: number, dir: 1 | -1) => {
    let next = from;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + dir + options.length) % options.length;
      if (!options[next]?.disabled) return next;
    }
    return from;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const key = event.key;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); return; }
    if (key === "Tab") { setOpen(false); return; }
    if (key === "ArrowDown") { event.preventDefault(); setActive((a) => step(a, 1)); return; }
    if (key === "ArrowUp") { event.preventDefault(); setActive((a) => step(a, -1)); return; }
    if (key === "Home") { event.preventDefault(); setActive(0); return; }
    if (key === "End") { event.preventDefault(); setActive(options.length - 1); return; }
    if (key === "Enter" || key === " ") { event.preventDefault(); commit(active); return; }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
      const now = Date.now();
      const state = typeahead.current;
      state.text = now - state.at > 700 ? key.toLowerCase() : state.text + key.toLowerCase();
      state.at = now;
      const hit = options.findIndex((option) => typeof option.label === "string" && option.label.toLowerCase().startsWith(state.text));
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        className={`oh-select oh-select-trigger${className ? ` ${className}` : ""}${open ? " is-open" : ""}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="oh-select-value">{selected ? selected.label : " "}</span>
        <svg className="oh-select-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && rect && createPortal(
        <div
          ref={menuRef}
          id={listId}
          role="listbox"
          className="oh-select-menu"
          style={{
            left: rect.left,
            minWidth: rect.width,
            maxHeight: rect.maxHeight,
            ...(rect.up ? { bottom: window.innerHeight - rect.top } : { top: rect.top }),
          }}
        >
          {options.map((option, index) => (
            <div
              key={`${option.value}-${index}`}
              data-index={index}
              role="option"
              aria-selected={option.value === current}
              aria-disabled={option.disabled || undefined}
              className={`oh-select-option${index === active ? " is-active" : ""}${option.value === current ? " is-selected" : ""}`}
              onPointerEnter={() => !option.disabled && setActive(index)}
              onClick={() => commit(index)}
            >
              <span>{option.label}</span>
              {option.value === current && <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 6.5 2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
