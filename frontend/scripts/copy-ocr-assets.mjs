import { copyFile, mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function packageDir(name) {
  return dirname(require.resolve(`${name}/package.json`));
}

const assets = [
  {
    from: resolve(packageDir("tesseract.js"), "dist/worker.min.js"),
    to: "worker.min.js",
  },
  {
    from: resolve(
      packageDir("tesseract.js-core"),
      "tesseract-core-relaxedsimd-lstm.wasm.js",
    ),
    to: "tesseract-core-relaxedsimd-lstm.wasm.js",
  },
  {
    from: resolve(
      packageDir("tesseract.js-core"),
      "tesseract-core-simd-lstm.wasm.js",
    ),
    to: "tesseract-core-simd-lstm.wasm.js",
  },
  {
    from: resolve(
      packageDir("tesseract.js-core"),
      "tesseract-core-lstm.wasm.js",
    ),
    to: "tesseract-core-lstm.wasm.js",
  },
  {
    from: resolve(
      packageDir("@tesseract.js-data/eng"),
      "4.0.0_best_int/eng.traineddata.gz",
    ),
    to: "eng.traineddata.gz",
  },
];

const targetDir = resolve(root, "public/ocr");
await mkdir(targetDir, { recursive: true });

for (const asset of assets) {
  const target = resolve(targetDir, asset.to);
  const [sourceStat, targetStat] = await Promise.all([
    stat(asset.from),
    stat(target).catch(() => null),
  ]);
  if (
    !targetStat ||
    targetStat.size !== sourceStat.size ||
    targetStat.mtimeMs < sourceStat.mtimeMs
  ) {
    await copyFile(asset.from, target);
  }
}
