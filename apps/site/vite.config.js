import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** Fills index.html and it/index.html from the one template in src/page.js. */
function pages() {
  let server;
  return {
    name: 'piko-pages',
    configureServer(s) {
      server = s;
    },
    transformIndexHtml: {
      order: 'pre',
      async handler(html, ctx) {
        const lang = /<html lang="(\w+)"/.exec(html)?.[1];
        if (!html.includes('<!--body-->')) return html;
        // in development the template is reloaded on every request, so the copy can be edited live
        const { head, body } = server ? await server.ssrLoadModule('/src/page.js') : await import('./src/page.js');
        return html.replace('<!--head-->', () => head(lang)).replace('<!--body-->', () => body(lang));
      },
    },
    handleHotUpdate({ file, server: s }) {
      if (/src\/(page|credits|wordmark|content\/\w+)\.js$/.test(file)) s.ws.send({ type: 'full-reload' });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [pages()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rolldownOptions: { input: { en: resolve(import.meta.dirname, 'index.html'), it: resolve(import.meta.dirname, 'it/index.html') } },
  },
});
