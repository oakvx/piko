import './style.css';
import { Demo, STEP } from './demo.js';
import { latestInstaller, megabytes } from './release.js';
import { nearest, stationAt } from './scroll.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const L = JSON.parse($('labels').textContent);
const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-aspect-ratio: 95/100), (max-width: 760px)'); // same query as style.css
const fill = (s, text) => s.replace('{text}', text);

$('lang').addEventListener('click', () => {
  try {
    localStorage.setItem('piko-lang', L.lang === 'en' ? 'it' : 'en');
  } catch {
    /* private window: the link still works */
  }
});

/* ---- shared state: sections write what they want on stage, the world reads it -------------- */
const sections = [...document.querySelectorAll('main > section')];
const INDEX = Object.fromEntries(sections.map((s, i) => [s.id, i]));
const stages = {};
let world = null;
let stopped = false;
let middle = 0;
let blocks = [];
let modeBlocks = [];

function measure() {
  const y = scrollY,
    box = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + y, bottom: r.bottom + y };
    };
  blocks = sections.map((s) => box(s.querySelector('.words')));
  modeBlocks = [...$('modes').children].map((li) => {
    const r = box(li.querySelector('h3'));
    return { top: r.top, bottom: r.top + 160 };
  });
  onScroll();
}

function onScroll() {
  middle = scrollY + innerHeight * (narrow.matches ? 0.74 : 0.5);
  const at = stationAt(middle, blocks),
    i = Math.round(at);
  if (world) world.goal = at;
  const foot = document.querySelector('.foot').getBoundingClientRect().top < innerHeight * 0.55;
  document.body.dataset.side = foot ? 'foot' : sections[i].classList.contains('right') ? 'right' : 'left';
  setMode(nearest(scrollY + innerHeight * (narrow.matches ? 0.66 : 0.45), modeBlocks));
  stages[INDEX.get].spoon = foot;
}
addEventListener('scroll', onScroll, { passive: true });

/* ---- what Piko says ------------------------------------------------------------------------ */
const bubble = $('bubble');
let bubbleUntil = 0;
function say(text, seconds = 3) {
  if (!world) return;
  bubble.textContent = text;
  bubble.hidden = false;
  bubbleUntil = performance.now() + seconds * 1000;
}

/* ---- hero ---------------------------------------------------------------------------------- */
stages[INDEX.hero] = {};
stages[INDEX.get] = {};
let met = false,
  greetings = 0;
function hero(lit, t) {
  const s = stages[INDEX.hero],
    awake = lit > 0.35;
  if (awake && !met) {
    met = true;
    s.until = t + 3.4;
    if (greetings++ < 3) say(L.bubble.wake, 2.6);
  } else if (!awake && met && lit < 0.12) {
    met = false;
    if (greetings < 3 && world.near === 0) say(L.bubble.sleep, 1.6);
  }
  const waving = met && t < (s.until ?? 0);
  s.right = waving ? 'raise' : 'rest';
  s.wave = waving;
  s.mood = waving ? { smile: 1 } : {};
}

const lampButton = $('lamp');
lampButton.addEventListener('click', () => {
  const on = !world.light.want;
  world.switchLight(on);
  lampButton.textContent = L.lamp[on ? 1 : 0];
});

/* ---- how it works -------------------------------------------------------------------------- */
const LAPTOP = [2.15, 1.75, -2.3];
const steps = $('steps'),
  request = $('request'),
  outcome = $('outcome'),
  again = $('again');
const demo = new Demo((state, d) => {
  const now = STEP[state];
  steps.classList.toggle('running', state !== 'idle');
  [...steps.children].forEach((li, i) => {
    li.classList.toggle('now', i === now && state !== 'cancelled');
    li.classList.toggle('past', i < now || state === 'completed');
    if (i === now && state !== 'idle') li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const hadFocus = request.contains(document.activeElement);
  request.hidden = state !== 'waiting';
  outcome.textContent = state === 'idle' ? '' : fill(L.how.status[state], d.text);
  const over = state === 'completed' || state === 'cancelled';
  again.hidden = !over;
  if (state === 'waiting') {
    $('r-text').textContent = fill(L.how.request.text, d.text);
    if ($('ask').contains(document.activeElement) || document.activeElement === document.body)
      $('request-title').focus({ preventScroll: true });
    request.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
    say(L.bubble.ask, 3);
  }
  if (hadFocus) (over ? again : outcome).focus?.({ preventScroll: true });
  if (state === 'completed') say(L.bubble.done, 2.4);
  if (state === 'cancelled') say(L.bubble.no, 2.6);
  $('ask').querySelector('button').disabled = !(state === 'idle' || over);
  requestAnimationFrame(measure);
});
$('ask').hidden = false;
$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if (demo.state !== 'idle') demo.reset();
  if (!demo.start($('wish').value)) $('wish').focus();
});
$('approve').addEventListener('click', () => demo.approve());
$('reject').addEventListener('click', () => demo.reject());
again.addEventListener('click', () => {
  demo.reset();
  $('wish').focus();
});

function how() {
  const p = demo.progress,
    text = demo.written,
    beam = { base: [-0.95, 0, -2.3], aim: [1.55, 0.3, -0.35] };
  const act = {
    idle: {},
    observing: { look: LAPTOP, lamp: beam, screen: { outlines: Math.min(1, p * 2.2) } },
    planning: { look: [1.3, 3.2, 5], left: 'hip', mood: { mouth: 0.35 }, screen: { outlines: 0.4 } },
    waiting: { right: 'raise', look: [0.2, 1.4, 7], mood: { wide: 1.08 }, screen: { target: 1, outlines: 0.25 } },
    executing: { right: 'press', look: LAPTOP, screen: { text, target: 0.8 } },
    verifying: { look: LAPTOP, lamp: beam, left: 'hip', screen: { text, outlines: 0.7 } },
    completed: { right: 'raise', mood: { smile: 1 }, screen: { text, check: 1 } },
    cancelled: { left: 'shrug', right: 'shrug', screen: {} },
  }[demo.state];
  stages[INDEX.how] = act;
}

/* ---- when it does not work --------------------------------------------------------------------- */
const troubles = [...$('troubles').querySelectorAll('button')];
const answers = [...$('answers').children];
const sample = $('wish').defaultValue;
const TROUBLE = {
  light: { dark: true },
  window: { left: 'raise', right: 'raise', mood: { wide: 1.14, mouth: 0.5 }, screen: { text: sample.slice(0, 9), other: 1 } },
  ghost: { left: 'shrug', right: 'shrug', mood: { frown: 0.8 }, screen: { ghost: 1 } },
  already: { left: 'hip', right: 'hip', mood: { frown: 0.2 }, screen: { text: sample, target: 0.8 } },
  password: { left: 'cover', right: 'cover', mood: { mouth: 0.4 }, screen: { password: 1 } },
  key: { left: 'raise', right: 'raise', mood: { wide: 1.12, mouth: 0.4 }, screen: { text: sample.slice(0, 4) } },
};
function tryOne(name) {
  for (const b of troubles) b.setAttribute('aria-pressed', String(b.dataset.trouble === name));
  for (const a of answers) a.hidden = a.dataset.answer !== name;
  stages[INDEX.limits] = TROUBLE[name] ?? {};
  if (name && name !== 'light') world?.poke(0.6, 1);
  requestAnimationFrame(measure);
}
for (const b of troubles) b.addEventListener('click', () => tryOne(b.getAttribute('aria-pressed') === 'true' ? null : b.dataset.trouble));
$('answers').classList.add('one'); // without JavaScript every answer stays on the page
for (const a of answers) a.hidden = true;
stages[INDEX.limits] = {};

/* ---- four ways to help ---------------------------------------------------------------------- */
const MODES = {
  work: {},
  teach: {
    at: [3.55, 0, 0.75],
    yaw: 0.3,
    look: [4.6, 0.9, -1.2],
    film: true,
    left: 'hip',
    lamp: { base: [2.5, 0, -2.9], aim: [4.3, 0.3, -0.5] },
    cam: { at: [3.75, 1.9, 7.6], to: [4.3, 1, -0.6] },
  },
  skills: {
    at: [6.75, 0, -0.75],
    yaw: -0.25,
    look: [5.9, 1.1, -2.9],
    right: 'raise',
    lamp: { base: [7.7, 0, -4.1], aim: [6.5, 0.4, -1.75] },
    cam: { at: [5.3, 1.9, 6.6], to: [6.1, 1.02, -2] },
  },
  coach: {
    at: [6.6, 0, 0.35],
    yaw: 0.35,
    look: [8.4, 1, -1],
    tv: true,
    right: 'point',
    mood: { mouth: 0.5 },
    lamp: { base: [5.6, 0, -2.4], aim: [7.45, 0.2, 0.2] },
    cam: { at: [7.15, 1.85, 8], to: [7.75, 0.95, -0.7] },
  },
};
let mode = -1;
function setMode(i) {
  if (i === mode) return;
  mode = i;
  const li = $('modes').children[i];
  stages[INDEX.what] = MODES[li.dataset.mode];
}

/* ---- what it says --------------------------------------------------------------------------- */
const lines = [...$('lines').querySelectorAll('button')];
let shout = 0;
lines.forEach((b) =>
  b.addEventListener('click', () => {
    for (const o of lines) o.setAttribute('aria-pressed', String(o === b));
    shout = 2.6;
    say(b.querySelector('span').textContent, 4);
    world?.poke(-0.3, 1.1);
  }),
);
function says(t, dt) {
  shout = Math.max(0, shout - dt);
  stages[INDEX.says] =
    shout > 0
      ? {
          yaw: 0.8,
          look: [-4.4, 0.9, 2.2],
          left: 'hip',
          right: 'hold',
          shout: 1,
          mood: { mouth: calm.matches ? 0.9 : 0.6 + 0.4 * Math.sin(t * 17), wide: 1.06 },
        }
      : { right: 'hold', yaw: 0.45 };
}

/* ---- download: also a request ----------------------------------------------------------------- */
const prepare = $('prepare'),
  parcel = $('parcel'),
  status = $('parcel-status');
prepare.hidden = false;
prepare.addEventListener('click', async () => {
  prepare.disabled = true;
  status.textContent = L.get.preparing;
  const file = await latestInstaller();
  prepare.disabled = false;
  if (!file) {
    status.textContent = L.get.failed;
    measure();
    return;
  }
  status.textContent = '';
  $('p-file').textContent = file.name;
  $('p-size').textContent = megabytes(file.size, L.lang);
  $('p-date').textContent = new Date(file.date).toLocaleDateString(L.lang, { day: 'numeric', month: 'long', year: 'numeric' });
  $('p-sum').textContent = file.sha256 ?? '—';
  $('fetch').href = file.url;
  parcel.hidden = false;
  prepare.hidden = true;
  Object.assign(stages[INDEX.get], { right: 'raise', wave: false, mood: { wide: 1.08 } });
  say(L.bubble.file, 3);
  measure();
  $('parcel-title').focus({ preventScroll: true });
  parcel.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
});
function close(text, act) {
  parcel.hidden = true;
  prepare.hidden = false;
  status.textContent = text;
  stages[INDEX.get] = act;
  measure();
}
$('fetch').addEventListener('click', () => setTimeout(() => close(L.get.done, { mood: { smile: 1 }, right: 'raise', wave: true }), 60));
$('leave').addEventListener('click', () => {
  close(L.get.refused, {});
  prepare.focus();
});

/* ---- the red button ---------------------------------------------------------------------------- */
const stop = $('stop');
function setStopped(on) {
  stopped = on;
  root.classList.toggle('stopped', on);
  stop.setAttribute('aria-pressed', String(on));
  stop.querySelector('.stop-word').textContent = on ? L.ui.go : L.ui.stop;
  world.setStopped(on);
  say(on ? L.bubble.stop : L.bubble.go, on ? 2.2 : 1.8);
}
stop.addEventListener('click', () => setStopped(!stopped));

/* ---- pointer ------------------------------------------------------------------------------------ */
const free = (e) => !e.target.closest?.('.words, .top, .stop, .foot, .bubble');
function aim(e) {
  if (!world) return;
  world.pointer.x = (e.clientX / world.w) * 2 - 1;
  world.pointer.y = 1 - (e.clientY / world.h) * 2;
  world.pointer.want = 1;
  world.pointer.seen = performance.now();
}
function listen() {
  let pokes = 0;
  addEventListener(
    'pointermove',
    (e) => {
      if (!world) return;
      aim(e);
      if (e.pointerType === 'mouse') root.style.cursor = free(e) && world.pick(world.pointer.x, world.pointer.y) ? 'pointer' : '';
    },
    { passive: true },
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (free(e)) aim(e);
    },
    { passive: true },
  );
  addEventListener('click', (e) => {
    if (!world || !free(e)) return;
    aim(e);
    const what = world.pick(world.pointer.x, world.pointer.y);
    if (what === 'button') setStopped(!stopped);
    else if (what === 'piko' && !stopped) {
      world.poke(world.pointer.x, 1.3);
      say(L.bubble.poke[pokes++ % L.bubble.poke.length], 2.2);
    }
  });
  document.addEventListener('pointerleave', () => {
    if (world) world.pointer.want = 0;
  });
}

/* ---- start ---------------------------------------------------------------------------------------- */
function webgl() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** With the 3D, or with a photograph of the same desk. Whatever only makes sense with the 3D goes with it. */
function scene(on) {
  root.classList.toggle('ready', on);
  root.classList.toggle('lit', on);
  root.classList.toggle('still', !on);
  for (const id of ['stop', 'lamp-line', 'lines-hint', 'foot-button']) $(id).hidden = !on;
  for (const b of lines) b.disabled = !on;
  measure();
}

/** No 3D here. The words and the demonstrations work the same. */
function still() {
  const was = world;
  world = null;
  scene(false);
  bubble.hidden = true;
  if (stopped) root.classList.toggle('stopped', (stopped = false));
  if (was) setTimeout(() => was.dispose(), 1500); // once the photograph has faded in
}

async function start() {
  measure();
  addEventListener('resize', () => {
    world?.resize();
    measure();
  });
  document.fonts?.ready.then(measure);
  requestAnimationFrame(frame);
  if (!webgl() || params.has('still')) {
    still();
    return;
  }
  const loading = $('loading');
  loading.hidden = false;
  try {
    const { World } = await import('./world/world.js');
    await document.fonts?.load('700 40px Besley').catch(() => {});
    const w = new World($('scene'), { labels: L, quality: params.get('q'), reduced: calm.matches, tooSlow: still });
    w.stages = stages;
    await w.load((k) => {
      $('percent').textContent = `${Math.min(100, Math.round(k * 100))}%`;
    });
    w.resize();
    world = w;
  } catch (e) {
    console.error(e);
    loading.hidden = true;
    still();
    return;
  }
  loading.hidden = true;
  calm.addEventListener('change', () => {
    if (world) world.reduced = calm.matches;
  });
  scene(true);
  world.at = world.goal;
  if (world.goal > 0) world.intro = 0;
  listen();
  setTimeout(() => world?.switchLight(true), calm.matches ? 0 : 900);
  if (params.has('debug')) Object.assign(window, { piko: { world, demo, setStopped, say, stages } });
}

/* ---- the clock: the demonstration runs on it with or without the 3D --------------------------------- */
const h1 = document.querySelector('h1');
let last = performance.now(),
  t = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last,
    dt = Math.min(0.05, ms / 1000);
  last = now;
  if (document.hidden) return;
  if (!stopped) {
    t += dt;
    demo.tick(dt);
  }
  how();
  says(t, dt);
  if (world) draw(now, ms, dt);
}
function draw(now, ms, dt) {
  // after a while without a pointer the lamp goes back to Piko by itself
  const p = world.pointer;
  if (p.want && now - p.seen > 6000) p.want = 0;
  p.active += ((p.want ?? 0) - p.active) * (1 - Math.exp(-(p.want ? 9 : 1.6) * dt));
  if (!stopped) hero(world.near === 0 ? (world.lit ?? 0) : 1, t);
  const moved = world.update(dt);
  if (world.near === 0) {
    const r = h1.getBoundingClientRect(),
      s = world.lampOnScreen();
    h1.style.setProperty('--lx', `${s.x - r.left}px`);
    h1.style.setProperty('--ly', `${s.y - r.top}px`);
  }
  if (!bubble.hidden) {
    if (now > bubbleUntil) bubble.hidden = true;
    else {
      const s = world.project(1.62, 0.12),
        w = bubble.offsetWidth,
        h = bubble.offsetHeight;
      bubble.style.transform = `translate(${Math.min(innerWidth - w - 12, Math.max(12, s.x))}px, ${Math.max(70, s.y - h - 14)}px)`;
    }
  }
  if (moved) {
    world.render(dt);
    world.frame(ms); // last: it may decide that this computer should not draw at all
  }
}
start();
