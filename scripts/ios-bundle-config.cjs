// Hook de Capacitor (capacitor:copy:after), lo ejecuta `cap copy` y `cap sync`.
// En iOS la interfaz va DENTRO de la app: quita server.url de la copia que lee
// Xcode. capacitor.config.json no se toca, asi que Android sigue cargando el sitio.
// Con --check valida dist/ ANTES del sync: `cap sync` no se detiene si un hook falla.
const fs = require("fs");
const path = require("path");

const fail = (msg) => {
  console.error(`[ios-bundle] ${msg}`);
  process.exit(1);
};

const root = path.resolve(__dirname, "..");

function checkBundle(assetsDir) {
  if (!fs.existsSync(assetsDir)) fail("No hay interfaz compilada. Usa: npm run ios:sync");

  // Las VITE_* quedan incrustadas en el build local: sin ellas, pantalla en blanco.
  const js = fs
    .readdirSync(assetsDir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(assetsDir, f), "utf8"));
  if (js.some((s) => s.includes("[SENSITIVE]"))) {
    fail("Una variable VITE_* de .env.local vale [SENSITIVE]. Pon el valor real y repite npm run ios:sync");
  }
  if (!js.some((s) => /https:\/\/[a-z0-9]{20}\.supabase\.co/.test(s))) {
    fail("Falta VITE_SUPABASE_URL en .env.local. Corrigela y repite npm run ios:sync");
  }
  if (!js.some((s) => /sb_publishable_[\w-]{10,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}/.test(s))) {
    fail("Falta VITE_SUPABASE_KEY en .env.local. Corrigela y repite npm run ios:sync");
  }
}

if (process.argv.includes("--check")) {
  checkBundle(path.join(root, "dist", "assets"));
} else if (process.env.CAPACITOR_PLATFORM_NAME === "ios") {
  const appDir = path.join(root, "ios", "App", "App");
  const configPath = path.join(appDir, "capacitor.config.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  delete config.server;
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, "\t")}\n`);
  console.log("[ios-bundle] iOS usa la interfaz empaquetada (sin server.url).");
  checkBundle(path.join(appDir, "public", "assets"));
}
