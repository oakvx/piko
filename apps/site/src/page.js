/* One template, two languages. It runs at build time only (see vite.config.js), so the page is plain HTML:
   readable without JavaScript, and by search engines. */
import { LANGS, REPO, SITE } from './content/index.js';
import { AUTHORS } from './credits.js';
import { wordmark } from './wordmark.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const list = (names, and) => `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}`;

export function head(lang) {
  const t = LANGS[lang],
    root = lang === 'en' ? './' : '../',
    url = lang === 'en' ? SITE : `${SITE}${lang}/`;
  return `
    <title>${esc(t.meta.title)}</title>
    <meta name="description" content="${esc(t.meta.description)}">
    <link rel="canonical" href="${url}">
    <link rel="alternate" hreflang="en" href="${SITE}">
    <link rel="alternate" hreflang="it" href="${SITE}it/">
    <link rel="alternate" hreflang="x-default" href="${SITE}">
    <link rel="icon" href="${root}icon.svg" type="image/svg+xml">
    <link rel="icon" href="${root}icon-32.png" sizes="32x32" type="image/png">
    <link rel="apple-touch-icon" href="${root}icon-180.png">
    <meta name="theme-color" content="#0d0a07">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Piko">
    <meta property="og:title" content="${esc(t.meta.title)}">
    <meta property="og:description" content="${esc(t.meta.description)}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${SITE}social-${lang}.jpg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">`;
}

export function body(lang) {
  const t = LANGS[lang],
    { ui, hero, how, limits, what, says, home, get, foot } = t;
  const labels = {
    lang,
    bubble: t.bubble,
    screen: t.screen,
    tv: t.tv,
    ui,
    lamp: [hero.lampOn, hero.lampOff],
    how: { status: how.status, request: how.request, ask: how.ask, again: how.again },
    get,
    repo: REPO,
  };
  const row = (k, id, v = '') => `<div><dt>${esc(k)}</dt><dd${id ? ` id="${id}"` : ''}>${esc(v)}</dd></div>`;
  const troubles = esc(limits.try).replace(
    /\{(\w+)\}([,.]?)/g, // the comma goes inside: a button is one block, and after a long one it would start its own line
    (_, k, mark) =>
      `<button type="button" aria-pressed="false" data-trouble="${k}">${esc(limits.troubles[k].name)}${mark && `<span class="mark" aria-hidden="true">${mark}</span>`}</button>`,
  );
  return `
  <a class="skip" href="#content">${esc(ui.skip)}</a>
  <div class="room" role="img" aria-label="${esc(ui.scene)}"><canvas id="scene" aria-hidden="true"></canvas></div>
  <div class="shade" aria-hidden="true"></div>
  <p class="bubble" id="bubble" role="status" hidden></p>
  <p class="loading" id="loading" hidden><span>${esc(ui.loading)}</span> <span id="percent"></span></p>

  <header class="top">
    <a class="brand" href="#hero" aria-label="Piko">${wordmark()}</a>
    <nav>
      <a href="${t.other.href}" hreflang="${t.other.lang}" lang="${t.other.lang}" id="lang">${t.other.label}</a>
      <a href="${REPO}">${esc(ui.code)}</a>
    </nav>
  </header>

  <button class="stop" id="stop" type="button" aria-pressed="false" hidden><span class="stop-word">${esc(ui.stop)}</span><span class="stop-cap" aria-hidden="true"></span></button>

  <main id="content" tabindex="-1">
    <section id="hero" class="scene left">
      <div class="words">
        <h1>${esc(hero.title)}</h1>
        <p class="lead">${esc(hero.lead)}</p>
        <p class="actions"><a class="press" href="#get">${esc(hero.get)}</a> <a class="plain" href="#how">${esc(hero.watch)}</a></p>
        <p class="aside">${esc(hero.note)}</p>
        <p class="aside" id="lamp-line" hidden>${esc(hero.lampHint)} <button class="switch" id="lamp" type="button">${esc(hero.lampOff)}</button></p>
      </div>
    </section>

    <section id="how" class="scene left">
      <div class="words">
        <h2>${esc(how.title)}</h2>
        <p>${esc(how.lead)}</p>
        <form class="ask" id="ask" hidden>
          <label for="wish">${esc(how.field)}</label>
          <span class="ask-row"><input id="wish" type="text" maxlength="26" autocomplete="off" spellcheck="false" value="${esc(how.sample)}"> <button class="press" type="submit">${esc(how.ask)}</button></span>
        </form>
        <ol class="steps" id="steps">
          ${how.steps.map((s) => `<li>${esc(s)}</li>`).join('\n          ')}
        </ol>
        <div class="sheet" id="request" role="group" aria-labelledby="request-title" hidden>
          <h3 id="request-title" tabindex="-1">${esc(how.request.title)}</h3>
          <p id="r-text"></p>
          <p class="actions"><button class="press" id="approve" type="button">${esc(how.request.yes)}</button> <button class="refuse" id="reject" type="button">${esc(how.request.no)}</button></p>
        </div>
        <p class="outcome" id="outcome" role="status"></p>
        <button class="plain" id="again" type="button" hidden>${esc(how.again)}</button>
      </div>
    </section>

    <section id="limits" class="scene right">
      <div class="words">
        <h2>${esc(limits.title)}</h2>
        <p>${esc(limits.lead)}</p>
        <p class="try" id="troubles">${troubles}</p>
        <div class="answers" id="answers" role="status">
          ${Object.entries(limits.troubles)
            .map(
              ([k, v]) =>
                `<div data-answer="${k}"><b>${esc(v.name)}</b><p>${esc(v.plain)}</p><p><i lang="en">${esc(v.shown ?? v.real)}</i></p></div>`,
            )
            .join('\n          ')}
        </div>
        <h3>${esc(limits.honestTitle)}</h3>
        ${limits.honest.map((l) => `<p>${esc(l)}</p>`).join('\n        ')}
      </div>
    </section>

    <section id="what" class="scene left">
      <div class="words">
        <h2>${esc(what.title)}</h2>
        <ul class="modes" id="modes">
          ${Object.entries(what.modes)
            .map(([k, v]) => `<li data-mode="${k}"><h3>${esc(v.name)}</h3><p>${esc(v.text)}</p></li>`)
            .join('\n          ')}
        </ul>
      </div>
    </section>

    <section id="says" class="scene right">
      <div class="words">
        <h2>${esc(says.title)}</h2>
        <p>${esc(says.lead)} <span id="lines-hint" hidden>${esc(says.play)}</span></p>
        <ul class="lines" id="lines">
          ${says.lines.map((l) => `<li><button type="button" aria-pressed="false" disabled><i lang="en">${esc(l.code)}</i> <span>${esc(l.plain)}</span></button></li>`).join('\n          ')}
        </ul>
      </div>
    </section>

    <section id="home" class="scene left">
      <div class="words">
        <h2>${esc(home.title)}</h2>
        ${home.text.map((f) => `<p>${esc(f)}</p>`).join('\n        ')}
      </div>
    </section>

    <section id="get" class="scene left">
      <div class="words">
        <h2>${esc(get.title)}</h2>
        <p>${esc(get.lead)}</p>
        <p class="actions"><button class="press" id="prepare" type="button" hidden>${esc(get.prepare)}</button> <a class="plain" href="${REPO}/releases">${esc(get.direct)}</a></p>
        <div class="sheet" id="parcel" role="group" aria-labelledby="parcel-title" hidden>
          <h3 id="parcel-title" tabindex="-1">${esc(get.request.title)}</h3>
          <dl>${row(get.request.file, 'p-file')}${row(get.request.size, 'p-size')}${row(get.request.date, 'p-date')}${row(get.request.sign, '', get.request.signValue)}${row(get.request.sum, 'p-sum')}</dl>
          <p class="actions"><a class="press" id="fetch" href="${REPO}/releases">${esc(get.request.yes)}</a> <button class="refuse" id="leave" type="button">${esc(get.request.no)}</button></p>
        </div>
        <p class="outcome" id="parcel-status" role="status"></p>
        <p class="aside"><a href="${REPO}#readme">${esc(get.source)}</a></p>
      </div>
    </section>
  </main>

  <footer class="foot">
    <p id="foot-button" hidden>${esc(foot.text)}</p>
    <p class="aside">${esc(foot.legal)}</p>
    <p class="aside">${esc(foot.credits.replace('{authors}', list(AUTHORS, lang === 'it' ? 'e' : 'and')))} ${esc(foot.type)}</p>
  </footer>
  <script type="application/json" id="labels">${JSON.stringify(labels).replace(/</g, '\\u003c')}</script>`;
}
