/* Four levels of finish. The page starts from a guess and then trusts the clock, not the brand of GPU. */
export const LEVELS = [
  {
    dpr: 0.75,
    msaa: 0,
    post: false,
    ao: false,
    dof: false,
    shadow: 1024,
    steps: 9,
    samples: 3,
    dust: 200,
    transmission: 0.35,
    caustics: 90,
  },
  { dpr: 1, msaa: 2, post: true, ao: false, dof: false, shadow: 1024, steps: 11, samples: 4, dust: 450, transmission: 0.4, caustics: 120 },
  { dpr: 1.35, msaa: 4, post: true, ao: true, dof: true, shadow: 2048, steps: 14, samples: 6, dust: 800, transmission: 0.5, caustics: 150 },
  { dpr: 1.8, msaa: 4, post: true, ao: true, dof: true, shadow: 2048, steps: 14, samples: 7, dust: 900, transmission: 0.6, caustics: 170 },
];

export function guess(gl, forced) {
  if (forced !== null && forced !== undefined && forced !== '') return Math.min(3, Math.max(0, +forced));
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 0;
  if (matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700) return 1;
  return /intel|mali|adreno|uhd|iris/i.test(name) ? 1 : 2;
}

/** Steps down quickly when frames are late, up slowly when there is clear headroom. */
export class Governor {
  constructor(level, max, apply) {
    Object.assign(this, { level, max, apply, sum: 0, n: 0, cool: 40, good: 0 });
  }
  frame(ms) {
    if (ms > 250) return; // tab was away
    if (this.cool > 0) {
      this.cool--;
      return;
    }
    this.sum += ms;
    if (++this.n < 45) return;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    if (avg > 25 && this.level > 0) {
      this.max = this.level - 1;
      this.#set(this.level - 1);
      return;
    }
    this.good = avg < 9.5 ? this.good + 1 : 0;
    if (this.good >= 3 && this.level < this.max) this.#set(this.level + 1);
  }
  #set(level) {
    this.level = level;
    this.cool = 60;
    this.good = 0;
    this.apply(level);
  }
}
