/* Writes every logo, icon and token from mark.mjs, here, in the site and in the desktop app.
     cd apps/site && npm ci && npm run brand */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { COLOR, labels, symbol, symbolMono, tile, wordmark } from './mark.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sharp = createRequire(`${root}apps/site/package.json`)('sharp');
const at = (p) => root + p;
const text = (p, s) => {
  writeFileSync(at(p), `${s}\n`);
  console.log(p);
};
const png = (svg, size) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
/** small sizes get the drawing with less detail and tighter corners */
const icon = (size) => png(tile({ detail: size <= 24 ? 0 : 1, radius: size <= 24 ? 84 : 112 }), size);

const DESKTOP = 'apps/desktop/src/brand';
for (const d of ['brand/logo', 'brand/icon', 'apps/site/public', 'apps/desktop/src-tauri/icons', DESKTOP]) mkdirSync(at(d), { recursive: true });

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const tokens = `/* Written by brand/tools/build.mjs: change it there. */\n:root {\n${Object.entries(COLOR)
  .map(([k, v]) => `  --${kebab(k)}: ${v};`)
  .join('\n')}\n}`;
text('brand/tokens.css', tokens);
text(`${DESKTOP}/tokens.css`, tokens);
for (const p of ['brand/label.css', `${DESKTOP}/label.css`, 'apps/site/src/label.css']) text(p, labels());

const SWATCHES = ['night', 'paper', 'dim', 'honey', 'honeyLight', 'ink', 'red', 'redDark'];
text(
  'brand/palette.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 120" role="img" aria-label="Piko palette">${SWATCHES.map((k, i) => `<rect x="${i * 120}" width="120" height="120" fill="${COLOR[k]}"/>`).join('')}</svg>`,
);

text('brand/logo/wordmark-on-dark.svg', wordmark());
text(`${DESKTOP}/wordmark.svg`, wordmark());
text('brand/logo/wordmark-on-light.svg', wordmark({ letters: COLOR.ink, onLight: true }));
text('brand/logo/wordmark-black.svg', wordmark({ mono: '#000' }));
text('brand/logo/wordmark-paper.svg', wordmark({ mono: COLOR.paper }));
text('brand/logo/piko.svg', symbol());
text('brand/logo/piko-black.svg', symbolMono('#000'));
text('brand/logo/piko-paper.svg', symbolMono(COLOR.paper));
text('brand/icon/icon.svg', tile());

text('apps/site/public/icon.svg', tile());
text(
  'apps/site/src/wordmark.js',
  `/* Written by brand/tools/build.mjs: change it there. */\nexport const wordmark = () =>\n  \`${wordmark({ letters: 'currentColor', attrs: ' aria-hidden="true" focusable="false"' })}\`;`,
);
text('apps/desktop/src-tauri/icons/icon.svg', tile({ size: 1024 }));

for (const [p, size] of [
  ['brand/icon/icon-1024.png', 1024],
  ['brand/icon/icon-256.png', 256],
  ['apps/site/public/icon-32.png', 32],
  ['apps/desktop/src-tauri/icons/icon.png', 1024],
]) {
  writeFileSync(at(p), await icon(size));
  console.log(p);
}
// iOS cuts its own corners
writeFileSync(at('apps/site/public/icon-180.png'), await png(tile({ radius: 0 }), 180));

// the app works offline, so it carries its own copy of the type and of the picture on its first screen
for (const [from, to] of [
  ['apps/site/public/fonts/besley.woff2', `${DESKTOP}/besley.woff2`],
  ['apps/site/public/fonts/besley-italic.woff2', `${DESKTOP}/besley-italic.woff2`],
  ['apps/site/public/fonts/besley-ext.woff2', `${DESKTOP}/besley-ext.woff2`],
  ['apps/site/public/fonts/besley-italic-ext.woff2', `${DESKTOP}/besley-italic-ext.woff2`],
  ['apps/site/public/fonts/OFL.txt', `${DESKTOP}/OFL.txt`],
  ['apps/site/public/still.webp', `${DESKTOP}/desk.webp`],
]) {
  copyFileSync(at(from), at(to));
  console.log(to);
}

/* .ico: a small directory followed by PNG pictures */
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(icon));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
images.forEach((img, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(sizes[i] % 256, e);
  head.writeUInt8(sizes[i] % 256, e + 1);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(img.length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += img.length;
});
writeFileSync(at('apps/desktop/src-tauri/icons/icon.ico'), Buffer.concat([head, ...images]));
console.log('apps/desktop/src-tauri/icons/icon.ico');
