// Las funciones de /api no pasan por vite build: un error de sintaxis ahí
// solo aparece en producción. Esto las revisa antes de las pruebas.
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
const files = ["api", "lib"].flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js")).map((f) => `${d}/${f}`));
let bad = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { bad += 1; console.error(`✖ ${f}\n${String(e.stderr || e.message).split("\n").slice(0, 4).join("\n")}`); }
}
if (bad) process.exit(1);
console.log(`Sintaxis OK en ${files.length} archivos de api/ y lib/`);
