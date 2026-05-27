import { mkdir, copyFile } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("extension", { recursive: true });

await Promise.all([
  build({
    entryPoints: ["src/background.js"],
    bundle: true,
    format: "esm",
    target: "chrome116",
    outfile: "extension/background.js",
    legalComments: "none"
  }),
  build({
    entryPoints: ["src/content.js"],
    bundle: true,
    format: "iife",
    target: "chrome116",
    outfile: "extension/content.js",
    legalComments: "none"
  }),
  copyFile("src/content.css", "extension/content.css"),
  copyFile("src/popup.html", "extension/popup.html"),
  copyFile("src/popup.css", "extension/popup.css"),
  copyFile("src/popup.js", "extension/popup.js")
]);
