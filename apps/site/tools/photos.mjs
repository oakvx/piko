/* Takes the official pictures from the live scene. Needs Playwright with Chromium somewhere on the machine.
     npm run photos            all of them
     npm run photos -- banner  just one */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const PHOTOS = {
  still: [1600, 1000, 'apps/site/public/still.webp'],
  'social-en': [1200, 630, 'apps/site/public/social-en.jpg'],
  'social-it': [1200, 630, 'apps/site/public/social-it.jpg'],
  banner: [1600, 560, 'brand/social/banner.jpg'],
  github: [1280, 640, 'brand/social/github-preview.jpg'],
  asks: [1400, 760, 'brand/social/asks.jpg'],
};
const wanted = process.argv.slice(2);
const names = Object.keys(PHOTOS).filter((n) => !wanted.length || wanted.includes(n));

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/tools/photo.html?shot=`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all(
  names.map(async (name) => {
    const [width, height, file] = PHOTOS[name];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1.5 });
    page.on('console', (m) => m.type() === 'error' && console.error(name, m.text()));
    await page.goto(base + name);
    await page.waitForFunction(() => document.title === 'ready', null, { timeout: 180000 });
    const shot = sharp(await page.screenshot()).resize(width, height, { kernel: 'lanczos3' });
    await (file.endsWith('webp') ? shot.webp({ quality: 82 }) : shot.jpeg({ quality: 88, mozjpeg: true })).toFile(root + file);
    console.log(file);
    await page.close();
  }),
);
await browser.close();
await server.close();
