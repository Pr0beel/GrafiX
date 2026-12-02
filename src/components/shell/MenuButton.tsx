import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import Icon from "../Icon";

export interface MenuItem {
  label: string;
  onSelect: () => unknown;
  disabled?: boolean;
  hint?: string;
  danger?: boolean;
}

/** A small popup menu: closes on selection, Escape and outside clicks. */
export default function MenuButton({
  label,
  icon,
  items,
  className = "",
  align = "start",
  iconOnly = false,
  disabled = false,
}: {
  label: string;
  icon?: string;
  items: MenuItem[];
  className?: string;
  align?: "start" | "end";
  iconOnly?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const [popupStyle, setPopupStyle] = useState<CSSProperties | null>(null);
  // Меню рисуется поверх всего окна (fixed + portal): панели с overflow его не обрезают.
  useLayoutEffect(() => {
    if (!open) { setPopupStyle(null); return undefined; }
    const place = () => {
      const box = rootRef.current?.getBoundingClientRect();
      if (!box) return;
      const margin = 8;
      const below = window.innerHeight - box.bottom - margin;
      const up = below < 220 && box.top > below;
      const style: CSSProperties = {
        right: "auto",
        maxHeight: Math.max(160, (up ? box.top : below) - 4),
        ...(up ? { bottom: window.innerHeight - box.top + 4, top: "auto" } : { top: box.bottom + 4, bottom: "auto" }),
      };
      if (align === "end") { style.left = "auto"; style.right = Math.max(margin, window.innerWidth - box.right); }
      else style.left = Math.max(margin, Math.min(box.left, window.innerWidth - 240));
      setPopupStyle(style);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, align]);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) setOpen(false);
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
  return (
    <div className={`oh-menu ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        className={iconOnly ? "oh-icon-button" : "oh-button"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={iconOnly ? label : undefined}
        title={iconOnly ? label : undefined}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        {icon && <Icon name={icon} />}
        {!iconOnly && <span>{label}</span>}
        {!iconOnly && <Icon name="chevron-down" className="oh-menu-caret" />}
      </button>
      {open && popupStyle && createPortal(
        <div className={`oh-menu-popup is-floating align-${align}`} role="menu" id={menuId} ref={popupRef} style={popupStyle}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? "is-danger" : ""}
              disabled={item.disabled}
              title={item.disabled ? item.hint : undefined}
              onClick={() => {
                setOpen(false);
                void item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
