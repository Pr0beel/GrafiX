import { forwardRef, memo, useMemo, type ReactNode } from "react";

type Mode = "markdown" | "tex";

const MARKDOWN_INLINE = /(`[^`\n]*`|\$\$[^$\n]+\$\$|\$[^$\n]+\$|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|\[[^\]\n]*\]\([^)\n]*\)|\|)/g;
const TEX_INLINE = /(%.*$|\\[a-zA-Z@]+\*?|\$\$[^$\n]+\$\$|\$[^$\n]+\$|[{}])/g;

function inlineClass(token: string, mode: Mode): string {
  if (mode === "tex") {
    if (token.startsWith("%")) return "tk-quote";
    if (token.startsWith("\\")) return "tk-cmd";
    if (token === "{" || token === "}") return "tk-mark";
    return "tk-math";
  }
  if (token === "|") return "tk-mark";
  if (token.startsWith("`")) return "tk-code";
  if (token.startsWith("$")) return "tk-math";
  if (token.startsWith("[")) return "tk-link";
  return "tk-strong";
}

function highlightInline(text: string, mode: Mode): ReactNode[] {
  const regex = mode === "tex" ? TEX_INLINE : MARKDOWN_INLINE;
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  regex.lastIndex = 0;
  for (let match = regex.exec(text); match; match = regex.exec(text)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(<span key={key++} className={inlineClass(match[0], mode)}>{match[0]}</span>);
    last = match.index + match[0].length;
    if (match[0].length === 0) regex.lastIndex++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

interface Line {
  number: number;
  node: ReactNode;
}

function buildLines(value: string, mode: Mode): Line[] {
  const rows = value.split("\n");
  let fenced = false;
  return rows.map((row, index) => {
    let node: ReactNode;
    if (mode === "markdown") {
      if (/^\s*(```|~~~)/.test(row)) {
        fenced = !fenced;
        node = <span className="tk-code">{row}</span>;
      } else if (fenced) {
        node = <span className="tk-code">{row}</span>;
      } else if (/^\s{0,3}#{1,6}\s/.test(row)) {
        node = <span className="tk-heading">{row}</span>;
      } else if (/^\s*>/.test(row)) {
        node = <span className="tk-quote">{row}</span>;
      } else {
        const list = /^(\s*(?:[-*+]|\d+\.)\s)(.*)$/.exec(row);
        node = list
          ? <><span className="tk-mark">{list[1]}</span>{highlightInline(list[2], mode)}</>
          : highlightInline(row, mode);
      }
    } else {
      node = highlightInline(row, mode);
    }
    return { number: index + 1, node };
  });
}

/**
 * Невидимый «двойник» текстового поля: показывает номера строк и подсветку разметки.
 * Тот же шрифт, отступы и перенос строк, что у textarea, поэтому строки совпадают по высоте.
 */
const EditorMirror = memo(
  forwardRef<HTMLDivElement, { value: string; mode: Mode }>(function EditorMirror({ value, mode }, ref) {
    const lines = useMemo(() => buildLines(value, mode), [value, mode]);
    return (
      <div className="editor-mirror" aria-hidden="true">
        <div className="editor-mirror-inner" ref={ref}>
          {lines.map((line) => (
            <div className="editor-mirror-line" key={line.number}>
              <i>{line.number}</i>
              {line.node}
              {"​"}
            </div>
          ))}
        </div>
      </div>
    );
  }),
);

export default EditorMirror;
