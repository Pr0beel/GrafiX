/**
 * Прокручивает ближайший прокручиваемый контейнер так, чтобы элемент оказался вверху.
 * В отличие от element.scrollIntoView не двигает внешние контейнеры с overflow: hidden — иначе весь
 * интерфейс «съезжает» вверх и снизу остаётся пустая область.
 */
export function scrollWithin(element: HTMLElement | null, offset = 12) {
  if (!element) return;
  let scroller: HTMLElement | null = element.parentElement;
  while (scroller && scroller !== document.body && scroller !== document.documentElement) {
    const overflow = getComputedStyle(scroller).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && scroller.scrollHeight > scroller.clientHeight + 1) break;
    scroller = scroller.parentElement;
  }
  if (!scroller || scroller === document.body || scroller === document.documentElement) return;
  const top = scroller.scrollTop + element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

const NEVER_SCROLLS = [".app", ".workspace", ".document-view-shell", ".auxiliary-view-shell", "#root"];

/** Страховка: контейнеры оболочки не должны прокручиваться — возвращаем их на место. */
export function installShellScrollGuard() {
  document.addEventListener(
    "scroll",
    (event) => {
      const target = event.target;
      if (target === document || target === document.documentElement || target === document.body) {
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
        return;
      }
      if (target instanceof HTMLElement && NEVER_SCROLLS.some((selector) => target.matches(selector))) {
        if (target.scrollTop) target.scrollTop = 0;
        if (target.scrollLeft) target.scrollLeft = 0;
      }
    },
    true,
  );
}
