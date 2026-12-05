import { rowsToMarkdown } from "./tabularImport";
import { BoundedZipReader } from "./zipReader";

const decoder = new TextDecoder();

function decodeXml(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, decimal) =>
      String.fromCodePoint(Number(decimal)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function textNodes(xml: string) {
  // Phonetic hints (<rPh>) carry reading aids, not the visible cell text.
  return [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/gi, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)]
    .map((match) => decodeXml(match[1]))
    .join("");
}

function columnIndex(reference: string) {
  const letters = reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase() || "A";
  let value = 0;
  for (const letter of letters)
    value = value * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, value - 1);
}

/** Excel stores 0.1 + 0.2 as 0.30000000000000004; show what the cell shows. */
function numberText(raw: string) {
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value)) return raw;
  return String(Number(value.toPrecision(15)));
}

function sheetRows(xml: string, sharedStrings: string[]) {
  const rows: string[][] = [];
  // Empty rows and styled empty cells are self-closing (<row r="3"/>, <c r="B1" s="2"/>).
  // Matching them as open tags would swallow the next element and shift values.
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gi)) {
    const row: string[] = [];
    const body = rowMatch[2] || "";
    let nextColumn = 0;
    for (const cellMatch of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi)) {
      const attributes = cellMatch[1] || "";
      const contents = cellMatch[2] || "";
      const reference = /\br="([^"]+)"/i.exec(attributes)?.[1];
      const type = /\bt="([^"]+)"/i.exec(attributes)?.[1] || "n";
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i.exec(contents)?.[1] || "";
      let value = decodeXml(raw);
      if (type === "s") value = sharedStrings[Number(raw)] || "";
      else if (type === "inlineStr") value = textNodes(contents);
      else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
      else if (type === "n") value = numberText(value);
      // The r attribute is optional: a cell without it follows the previous one.
      const column = reference ? columnIndex(reference) : nextColumn;
      nextColumn = column + 1;
      if (column >= 100) throw new Error("В XLSX больше 100 столбцов.");
      row[column] = value;
    }
    if (row.some((value) => String(value || "").length)) {
      rows.push(Array.from({ length: row.length }, (_, index) => row[index] || ""));
      if (rows.length > 2000) throw new Error("В XLSX больше 2000 строк.");
    }
  }
  if (!rows.length) throw new Error("Первый лист XLSX пуст.");
  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => [
    ...row,
    ...Array.from({ length: width - row.length }, () => ""),
  ]);
}

/**
 * The first tab is the first <sheet> of workbook.xml. Its file name does not
 * follow the tab order once sheets are moved, so resolve it through the rels.
 */
async function firstSheetPath(zip: BoundedZipReader) {
  try {
    const workbook = await zip.read("xl/workbook.xml");
    const rels = await zip.read("xl/_rels/workbook.xml.rels");
    if (!workbook || !rels) return null;
    const sheets = [...decoder.decode(workbook).matchAll(/<sheet\b([^>]*)\/?>/gi)].map((match) => match[1] || "");
    const visible = sheets.find((attributes) => !/\bstate="(?:hidden|veryHidden)"/i.test(attributes)) || sheets[0];
    const id = visible && /\br:id="([^"]+)"/i.exec(visible)?.[1];
    if (!id) return null;
    for (const match of decoder.decode(rels).matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
      const attributes = match[1] || "";
      if (/\bId="([^"]+)"/i.exec(attributes)?.[1] !== id) continue;
      const target = /\bTarget="([^"]+)"/i.exec(attributes)?.[1];
      if (!target) return null;
      const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
      const normalized = path.split("/").reduce<string[]>((parts, part) => {
        if (part === "..") parts.pop();
        else if (part && part !== ".") parts.push(part);
        return parts;
      }, []).join("/");
      return zip.names().includes(normalized) ? normalized : null;
    }
  } catch {
    /* Fall back to the lowest-numbered worksheet. */
  }
  return null;
}

export async function xlsxToMarkdown(buffer: ArrayBuffer) {
  if (buffer.byteLength > 16 * 1024 * 1024)
    throw new Error("XLSX больше 16 МБ.");
  const zip = new BoundedZipReader(buffer);
  const sharedBytes = await zip.read("xl/sharedStrings.xml");
  const sharedStrings = sharedBytes
    ? [...decoder.decode(sharedBytes).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/gi)].map(
        (match) => textNodes(match[1] || ""),
      )
    : [];
  const sheetName = await firstSheetPath(zip) || zip
    .names()
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))[0];
  if (!sheetName) throw new Error("В XLSX не найден лист с данными.");
  const sheetBytes = await zip.read(sheetName);
  if (!sheetBytes) throw new Error("Не удалось прочитать первый лист XLSX.");
  return rowsToMarkdown(sheetRows(decoder.decode(sheetBytes), sharedStrings));
}
