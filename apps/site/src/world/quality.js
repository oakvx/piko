/* Four levels of finish. The page starts from a guess and then trusts the clock, not the brand of GPU. */
export const LEVELS = [
  {
    dpr: 0.75,
    msaa: 0,
    post: false,
    ao: false,
    dof: 0,
    shadow: 1024,
    steps: 9,
    samples: 3,
    dust: 200,
    transmission: 0.35,
    caustics: 90,
  },
  { dpr: 1, msaa: 2, post: true, ao: false, dof: 0, shadow: 1024, steps: 11, samples: 4, dust: 450, transmission: 0.4, caustics: 120 },
  { dpr: 1.35, msaa: 4, post: true, ao: true, dof: 0.5, shadow: 2048, steps: 14, samples: 6, dust: 800, transmission: 0.5, caustics: 150 },
  { dpr: 1.8, msaa: 4, post: true, ao: true, dof: 0.75, shadow: 2048, steps: 14, samples: 7, dust: 900, transmission: 0.6, caustics: 170 },
];

export function guess(gl, forced) {
  if (forced !== null && forced !== undefined && forced !== '') return Math.min(3, Math.max(0, +forced));
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 0;
  if (matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700) return 1;
  return /intel|mali|adreno|uhd|iris/i.test(name) ? 1 : 2;
}

/**
 * Steps down quickly when frames are late, up slowly when there is clear headroom.
 * It goes by the middle frame of each batch, so a stumble while something loads does not count.
 * Level -1 means that this computer should not be asked to draw at all.
 */
export class Governor {
  constructor(level, max, apply) {
    Object.assign(this, { level, max, apply, floor: 0, start: null, wait: 700, good: 0, bad: 0, gaps: 0, spent: 0, times: [] });
  }

  frame(ms) {
    // one long gap is a tab that was away, several in a row are a computer that can't keep up
    this.gaps = ms > 250 ? this.gaps + 1 : 0;
    if (this.gaps === 1 || this.gaps === 2) return;
    if (this.wait > 0) {
      this.wait -= ms;
      return;
    }
    this.spent += ms;
    if (this.times.push(ms) < 45 && this.spent < 1000) return;
    const middle = this.times.sort((a, b) => a - b)[this.times.length >> 1];
    this.times = [];
    this.spent = 0;
    this.#judge(middle);
  }

  #judge(ms) {
    const late = ms > 25;
    if (late && this.level > this.floor) {
      this.start ??= { level: this.level, ms };
      this.max = this.level - 1;
      this.#set(this.max);
      return;
    }
    this.bad = this.level === 0 && ms > 90 ? this.bad + 1 : 0;
    if (this.bad === 2) this.#set(-1);
    if (this.bad) return;
    const start = this.start;
    this.start = null;
    if (late && start && ms > start.ms * 0.9) {
      // all the way down and no faster: the screen is the slow one (saving battery does this), so give the effects back
      this.floor = this.max = start.level;
      this.#set(start.level);
      return;
    }
    this.good = ms < 9.5 ? this.good + 1 : 0;
    if (this.good >= 3 && this.level < this.max) this.#set(this.level + 1);
  }

  #set(level) {
    this.level = level;
    this.wait = 700; // new shaders, new sizes: let it settle before looking again
    this.good = 0;
    this.apply(level);
  }
}
