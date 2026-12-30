import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const bundle = await build({
  stdin: {
    contents:
      "import {createRoot} from 'react-dom/client'; import Lab from './src/Lab'; createRoot(document.getElementById('root')).render(<Lab/>)",
    resolveDir: process.cwd(),
    loader: "jsx",
  },
  jsx: "automatic",
  bundle: true,
  write: false,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/index.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aegis | Release evaluation lab</title><style>${readFileSync("app/style.css")}</style><div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script></html>`,
);
const remote = await build({
  stdin: {
    contents:
      "import {createRoot} from 'react-dom/client'; import Lab from './src/Lab'; createRoot(document.getElementById('root')).render(<Lab remote api/>)",
    resolveDir: process.cwd(),
    loader: "jsx",
  },
  jsx: "automatic",
  bundle: true,
  write: false,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
writeFileSync("dist/app.js", remote.outputFiles[0].text);
writeFileSync("dist/style.css", readFileSync("app/style.css"));
writeFileSync(
  "dist/private.html",
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aegis | Private review</title><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/app.js"></script></html>',
);
await build({
  entryPoints: ["server/lambda.mjs"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  outfile: "dist/index.cjs",
  minify: true,
});
