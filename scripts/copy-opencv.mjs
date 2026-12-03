import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
const packageRoot = new URL('../node_modules/@techstark/opencv-js/', import.meta.url);
const original = await readFile(new URL('dist/opencv.js', packageRoot), 'utf8');
// OpenCV's UMD build uses the classic top-level receiver to publish its factory.
// Preserve that receiver inside module workers and keep the WASM source local.
const wrapped = 'const engine = (function () {\n' + original +
  '\nreturn typeof cv === "undefined" ? globalThis.cv : cv;\n}).call(globalThis);\nexport default engine;\n';
await writeFile(new URL('../public/opencv.mjs', import.meta.url), wrapped);
await copyFile(new URL('LICENSE', packageRoot), new URL('../public/opencv-LICENSE.txt', import.meta.url));
