/* The flat mark. Same silhouette as the sculpted mascot, drawn with a handful of curves.
   Origin at the feet, y down, 1 unit = 1 mm of the toy. */
import { readFileSync } from 'node:fs';

export const COLOR = {
  night: '#0d0a07',
  paper: '#f3e6cf',
  dim: '#c0ad8b',
  ink: '#1a0a03',
  honeyLight: '#ffcf5c',
  honey: '#f2a31f',
  honeyDeep: '#cf5f0c',
  honeyEdge: '#8a3f08',
  red: '#e0261c',
  redLight: '#ff5a44',
  redDark: '#8f0f0a',
  ring: '#a99a7d',
};
const C = COLOR;
export const BODY = 'M64.5-44C64.5-97.6 45.5-126 0-126S-64.5-97.6-64.5-44C-64.5-12.2-58.9 0 0 0S64.5-12.2 64.5-44Z';
const FEET = 'M-42.5-5a18 10 0 0 0 36 0zM42.5-5a18 10 0 0 1-36 0z';
const CAP = 'M-22.8-133.4C-22.8-143-14.6-146.6 0-146.6S22.8-143 22.8-133.4c0 2.6-1.6 3.6-3.6 3.6h-38.4c-2 0-3.6-1-3.6-3.6z';

const eye = (x, y, w, h) =>
  `<rect x="${+(x - w / 2).toFixed(2)}" y="${+(y - h / 2).toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}" rx="${+(w / 2).toFixed(2)}"/>`;

/** the red button, sitting on a body whose top is at y = -122.5 */
const button = (id, k = 1.22) =>
  `<g transform="translate(0 -122.5) scale(${k}) translate(0 122.5)"><rect x="-20.6" y="-127.6" width="41.2" height="5.6" rx="2.2" fill="${C.paper}"/><path d="M-20.6-124.6h41.2v.4a2.2 2.2 0 0 1-2.2 2.2h-36.8a2.2 2.2 0 0 1-2.2-2.2z" fill="${C.ring}"/><rect x="-13.6" y="-131" width="27.2" height="3.6" fill="${C.ink}"/><path d="${CAP}" fill="url(#${id}r)"/><path d="M-14-141.8c3.8-1.7 8.4-2.2 13-2.2" stroke="#fff" stroke-opacity=".8" stroke-width="2" stroke-linecap="round" fill="none"/></g>`;
const redGradient = (id) =>
  `<linearGradient id="${id}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.redLight}"/><stop offset=".45" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient>`;

/** detail 2 = whole jelly, 1 = app icon, 0 = flat colours for 16 px */
export function piko({ detail = 2, id = 'k', eyes = 1.12 } = {}) {
  if (detail === 0)
    return `<path d="${BODY}${FEET}" fill="${C.honey}"/><path d="M-30-122.5c0-16 11-23 30-23s30 7 30 23z" fill="${C.red}"/><g fill="${C.ink}">${eye(-19, -73.5, 18.6, 28)}${eye(19, -73.5, 18.6, 28)}</g>`;
  return (
    `<defs><radialGradient id="${id}a" gradientUnits="userSpaceOnUse" cx="-6" cy="-72" r="84"><stop offset="0" stop-color="${C.honeyLight}"/><stop offset=".48" stop-color="${C.honey}"/><stop offset="1" stop-color="${C.honeyDeep}"/></radialGradient><radialGradient id="${id}b" gradientUnits="userSpaceOnUse" cx="30" cy="-14" r="58"><stop offset="0" stop-color="${C.honeyLight}" stop-opacity=".62"/><stop offset="1" stop-color="${C.honeyLight}" stop-opacity="0"/></radialGradient>${redGradient(id)}<clipPath id="${id}c"><path d="${BODY}"/></clipPath></defs>` +
    `<path d="${FEET}" fill="${C.honeyDeep}"/><path d="${BODY}" fill="url(#${id}a)"/><path d="${BODY}" fill="url(#${id}b)"/>` +
    `<g clip-path="url(#${id}c)" fill="none"><path d="${BODY}" stroke="${C.honeyEdge}" stroke-opacity=".55" stroke-width="7"/><path d="${BODY}" stroke="${C.honeyLight}" stroke-opacity=".5" stroke-width="2.4"/>${detail > 1 ? '<path d="M19-108l17 5 5 15-17-4z" fill="#fff" fill-opacity=".34"/><path d="M-46-84c3-13 10-22 21-27" stroke="#fff" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>' : '<path d="M-45-82c3-13 10-22 20-27" stroke="#fff" stroke-opacity=".7" stroke-width="6" stroke-linecap="round"/>'}</g>` +
    `${button(id)}<g fill="${C.ink}">${eye(-16, -73.5, 10.6 * eyes, 16 * eyes)}${eye(16, -73.5, 10.6 * eyes, 16 * eyes)}</g><path d="M-6-62.2q6 6.4 12 0" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/><g fill="#fff"><circle cx="-18" cy="-77.6" r="1.9"/><circle cx="14" cy="-77.6" r="1.9"/></g>`
  );
}

const svg = (box, inner, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${attrs}>${inner}</svg>`;
const LABEL = ' role="img" aria-label="Piko"';

/** Piko alone */
export const symbol = ({ detail = 2, attrs = LABEL } = {}) => svg('-74 -160 148 166', piko({ detail, id: 's' }), attrs);
/** one colour, for stamps, engravings and the tray: the face is cut out */
export const symbolMono = (color = '#000', attrs = LABEL) =>
  svg(
    '-74 -160 148 166',
    `<mask id="m"><rect x="-80" y="-170" width="160" height="180" fill="#fff"/><g fill="#000">${eye(-17, -73, 13, 20)}${eye(17, -73, 13, 20)}<path d="M-7-58q7 7.5 14 0" fill="none" stroke="#000" stroke-width="4" stroke-linecap="round"/></g></mask><g fill="${color}"><path d="${FEET}"/><path mask="url(#m)" d="${BODY}"/><path d="M-28-133.5C-28-147-18-152 0-152S28-147 28-133.5c0 2.8-1.8 4-4 4h-48c-2.2 0-4-1.2-4-4z"/></g>`,
    attrs,
  );

/** app tile: night, a pool of light and Piko standing in it */
export function tile({ size = 512, radius = 112, detail = 1 } = {}) {
  const floor = detail
    ? `<ellipse cx="262" cy="424" rx="196" ry="38" fill="${C.honey}" fill-opacity=".34"/><ellipse cx="290" cy="428" rx="104" ry="15" fill="${C.honeyLight}" fill-opacity=".85"/>`
    : '';
  return svg(
    '0 0 512 512',
    `<defs><radialGradient id="tn" cx=".5" cy=".52" r=".62"><stop offset="0" stop-color="#452209"/><stop offset="1" stop-color="${C.night}"/></radialGradient></defs><rect width="512" height="512" rx="${radius}" fill="url(#tn)"/>${floor}<g transform="translate(256 ${detail ? 424 : 452}) scale(${detail ? 2.38 : 2.72})">${piko({ detail, id: 't' })}</g>`,
    ` width="${size}" height="${size}"${LABEL}`,
  );
}

/* ---- the label ------------------------------------------------------------------------------- */
/** A jar label: four bites out of the corners and a thin line that follows them. It is stretched with border-image,
    so only the corners have to be drawn: `cut` is where the straight part starts. */
function label({ fill, line = C.ink, bite, gap, inset, cut }) {
  const S = cut * 4,
    R = bite + gap,
    a = +Math.sqrt(R * R - inset * inset).toFixed(2),
    b = +(S - a).toFixed(2),
    e = S - inset,
    f = S - bite;
  const edge = `M${bite} 0H${f}A${bite} ${bite} 0 0 0 ${S} ${bite}V${f}A${bite} ${bite} 0 0 0 ${f} ${S}H${bite}A${bite} ${bite} 0 0 0 0 ${f}V${bite}A${bite} ${bite} 0 0 0 ${bite} 0z`;
  const thin = `M${a} ${inset}H${b}A${R} ${R} 0 0 0 ${e} ${a}V${b}A${R} ${R} 0 0 0 ${b} ${e}H${a}A${R} ${R} 0 0 0 ${inset} ${b}V${a}A${R} ${R} 0 0 0 ${a} ${inset}z`;
  const drawing = `<svg xmlns='http://www.w3.org/2000/svg' width='${S}' height='${S}'>${fill ? `<path fill='${fill}' d='${edge}'/>` : ''}<path fill='none' stroke='${line}' stroke-width='1.5' d='${thin}'/></svg>`;
  return `url("data:image/svg+xml,${drawing.replace(/[<>#]/g, encodeURIComponent)}")`;
}
const SMALL = { bite: 9, gap: 4, inset: 5, cut: 16 },
  LARGE = { bite: 17, gap: 6, inset: 9, cut: 28 };
/** use as: border: 16px solid; border-image: var(--label-press) 16 fill */
export const labels = () => `/* Written by brand/tools/build.mjs: change it there.
   border: 16px solid; border-image: var(--label-press) 16 fill;   (28 for the sheet) */
:root {
  --label-press: ${label({ ...SMALL, fill: C.honey })};
  --label-hover: ${label({ ...SMALL, fill: '#ffb636' })};
  --label-line: ${label({ ...SMALL })};
  --label-line-paper: ${label({ ...SMALL, line: C.paper })};
  --label-sheet: ${label({ ...LARGE, fill: '#f1e4cc' })};
}`;

/* ---- the word -------------------------------------------------------------------------------- */
const L = JSON.parse(readFileSync(new URL('./letters.json', import.meta.url)));
const I = { width: 82, height: 98 }; // Piko, slimmed down to letter width
const GAP = 7;

export function wordmark({ letters = C.paper, mono = null, attrs = LABEL, id = 'w', onLight = false } = {}) {
  let x = 0;
  const put = (ch) => {
    const out = `<path d="${L[ch].d}" fill="${mono ?? letters}" transform="translate(${x.toFixed(1)})"/>`;
    x += L[ch].width + GAP;
    return out;
  };
  const p = put('p');
  const cx = x + I.width / 2;
  x += I.width + GAP;
  const rest = put('k') + put('o');
  const sx = I.width / 129,
    sy = I.height / 126;
  const small = (dx, dy, w, h) => eye(dx, dy, w, h);
  const face = `${small(-11.5, -56, 9.2, 14.6)}${small(11.5, -56, 9.2, 14.6)}`;
  const smile = '<path d="M-4.6-44.6q4.6 4.8 9.2 0" fill="none" stroke-width="2.6" stroke-linecap="round"';
  let i;
  if (mono) {
    i = `<mask id="${id}m"><rect x="-60" y="-140" width="120" height="150" fill="#fff"/><g fill="#000" stroke="none">${face}</g>${smile} stroke="#000"/></mask><g fill="${mono}"><path mask="url(#${id}m)" transform="scale(${sx.toFixed(4)} ${sy.toFixed(4)})" d="${BODY}"/><path transform="translate(0 40) scale(1.12)" d="${CAP}"/></g>`;
    i = i.replace(
      `<path mask="url(#${id}m)" transform="scale(${sx.toFixed(4)} ${sy.toFixed(4)})" d="${BODY}"/>`,
      `<g mask="url(#${id}m)"><path transform="scale(${sx.toFixed(4)} ${sy.toFixed(4)})" d="${BODY}"/></g>`,
    );
  } else {
    const ring = onLight ? C.ring : C.paper;
    i =
      `<g transform="scale(${sx.toFixed(4)} ${sy.toFixed(4)})"><path d="${BODY}" fill="url(#${id}a)"/><path d="${BODY}" fill="url(#${id}b)"/><path d="M-47-78c2-15 9-26 21-32" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="6.5" stroke-linecap="round"/></g>` +
      `<g transform="translate(0 ${(-I.height + 1.5).toFixed(1)}) scale(1.12) translate(0 122.5)"><rect x="-19" y="-126.6" width="38" height="5" rx="2" fill="${ring}"/><rect x="-13" y="-130.4" width="26" height="4" fill="${C.ink}"/><path d="${CAP}" fill="url(#${id}r)"/><path d="M-14-141.8c3.8-1.7 8.4-2.2 13-2.2" stroke="#fff" stroke-opacity=".7" stroke-width="2" stroke-linecap="round" fill="none"/></g>` +
      `<g fill="${C.ink}">${face}</g>${smile} stroke="${C.ink}"/>`;
  }
  const defs = mono
    ? ''
    : `<defs><radialGradient id="${id}a" gradientUnits="userSpaceOnUse" cx="-6" cy="-72" r="84"><stop offset="0" stop-color="${C.honeyLight}"/><stop offset=".48" stop-color="${C.honey}"/><stop offset="1" stop-color="${C.honeyDeep}"/></radialGradient><radialGradient id="${id}b" gradientUnits="userSpaceOnUse" cx="30" cy="-14" r="58"><stop offset="0" stop-color="${C.honeyLight}" stop-opacity=".62"/><stop offset="1" stop-color="${C.honeyLight}" stop-opacity="0"/></radialGradient>${redGradient(id)}</defs>`;
  const width = x - GAP,
    top = L.k.top,
    bottom = L.p.bottom;
  return svg(
    `-2 ${(top - 2).toFixed(1)} ${(width + 4).toFixed(1)} ${(bottom - top + 4).toFixed(1)}`,
    `${defs}${p}<g transform="translate(${cx.toFixed(1)})">${i}</g>${rest}`,
    attrs,
  );
}
