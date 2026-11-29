// Проверяет, что слой размеров ГОСТ 2.307 (только превью) не подключён к генерации
// траекторий, G-code и слою связи с плоттером. Запускается в CI: npm run verify:overlay.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const guardedDirectories = ["src/plotter", "src/gcode", "windows", "macos"];
const skippedDirectories = new Set(["node_modules", "bin", "obj", "build", ".build"]);
const extensions = new Set([".ts", ".tsx", ".js", ".mjs", ".cs", ".swift"]);
const allowedFiles = new Set(["src/plotter/gostDimensions.ts"]);
const forbiddenTokens = ["gostDimensions", "PreviewOverlay", "GOST_2_307", "buildGostOverlay"];

const violations = [];

function walk(directory) {
  let entries;
  try { entries = readdirSync(directory); } catch { return; }
  for (const name of entries) {
    const path = join(directory, name);
    const stats = statSync(path);
    if (stats.isDirectory()) {
      if (!skippedDirectories.has(name)) walk(path);
      continue;
    }
    const extension = name.slice(name.lastIndexOf("."));
    const relativePath = relative(root, path).split(sep).join("/");
    if (!extensions.has(extension) || allowedFiles.has(relativePath)) continue;
    const text = readFileSync(path, "utf8");
    for (const token of forbiddenTokens)
      if (text.includes(token)) violations.push(`${relativePath}: упоминает ${token}`);
  }
}

guardedDirectories.forEach((directory) => walk(join(root, directory)));

if (violations.length) {
  console.error("Слой размеров ГОСТ подключён к коду, который формирует траекторию или G-code:");
  violations.forEach((line) => console.error("  " + line));
  process.exit(1);
}
console.log("OK: размеры ГОСТ изолированы от траектории и G-code.");
