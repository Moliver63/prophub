import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { brandWords, readBrand } from "./shared/brand";

const id = process.env.BRAND || "proposito";
const data = readBrand(id);
const brand = brandWords(data);

/** Imagens que toda marca precisa ter. As da Propósito ficam em client/public; as das outras, em brands/<id>/assets. */
const ASSETS = ["logo-white.png", "logo-dark.png", "mark-white.png", "mark-dark.png", "favicon.ico", "favicon-32.png", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

/** Aplica nome, cores, ícones e manifesto da marca. Falta de imagem interrompe a montagem, para nunca sair o logo de outra empresa. */
function brandPlugin(): Plugin {
  const dir = path.resolve(__dirname, "brands", id, "assets");
  const own = id !== "proposito";
  if (own) { const missing = ASSETS.filter((f) => !fs.existsSync(path.join(dir, f))); if (missing.length) throw new Error(`Marca "${id}" sem as imagens: ${missing.join(", ")}.`); }
  const stub = "\0sem-partnership";
  return {
    name: "marca", enforce: "pre",
    resolveId: (src) => (!brand.partnership && /\/Partnership$/.test(src) ? stub : null),
    load: (m) => (m === stub ? "export default function SemPartnership() { return null; }" : null),
    transformIndexHtml(html) {
      const theme = Object.entries(brand.theme).map(([k, v]) => `${k}:${v}`).join(";");
      return html.replaceAll("%MARCA_SITE%", brand.site).replaceAll("%MARCA_COR%", brand.color)
        .replace("</head>", theme ? `  <style>html:root{${theme}}</style>\n</head>` : "</head>");
    },
    configureServer(s) {
      if (!own) return;
      s.middlewares.use((req, res, next) => { const f = (req.url ?? "").split("?")[0].slice(1); if (!ASSETS.includes(f)) return next(); fs.createReadStream(path.join(dir, f)).pipe(res); });
    },
    writeBundle(o) {
      const out = o.dir!;
      if (own) for (const f of ASSETS) fs.copyFileSync(path.join(dir, f), path.join(out, f));
      const file = path.join(out, "manifest.webmanifest");
      const manifest = fs.readFileSync(file, "utf8").replaceAll("%MARCA_SITE%", brand.site).replaceAll("%MARCA_HUB%", brand.hub).replaceAll("%MARCA_COR%", brand.color);
      fs.writeFileSync(file, manifest);
    },
  };
}

export default defineConfig({
  root: "client",
  plugins: [brandPlugin(), react()],
  define: { __BRAND__: JSON.stringify(data) },
  resolve: { alias: { "@shared": path.resolve(__dirname, "shared") } },
  build: {
    outDir: "../dist/public", emptyOutDir: true,
    // Bibliotecas que mudam pouco ficam num arquivo próprio, guardado em cache pelo navegador entre publicações.
    rollupOptions: { output: { manualChunks: { react: ["react", "react-dom", "wouter"], data: ["@trpc/client", "@trpc/react-query", "@tanstack/react-query"] } } },
  },
  server: { port: 5173, proxy: { "/api": "http://localhost:3000", "/mcp": "http://localhost:3000", "/uploads": "http://localhost:3000" } },
});
