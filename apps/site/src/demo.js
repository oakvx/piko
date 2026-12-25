/* The simulated run. Same states and the same order as src/piko/state.py, minus the ones this page never reaches.
   Nothing here talks to a computer: it only moves a clock and calls `onChange`. */
export const FLOW = {
  idle: ['observing'],
  observing: ['planning', 'idle'],
  planning: ['waiting', 'idle'],
  waiting: ['executing', 'cancelled', 'idle'],
  executing: ['verifying', 'idle'],
  verifying: ['completed', 'idle'],
  completed: ['idle', 'observing'],
  cancelled: ['idle', 'observing'],
};
/** seconds spent in each automatic state; `waiting` has none, on purpose */
export const TIMES = { observing: 2.4, planning: 2.2, executing: 2.6, verifying: 1.8 };
const NEXT = { observing: 'planning', planning: 'waiting', executing: 'verifying', verifying: 'completed' };
/** which of the five steps is lit in each state */
export const STEP = { idle: -1, observing: 0, planning: 1, waiting: 2, executing: 3, verifying: 4, completed: 4, cancelled: 2 };
export const MAX_TEXT = 26;

export class Demo {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.state = 'idle';
    this.text = '';
    this.clock = 0;
  }

  #go(state) {
    if (!FLOW[this.state].includes(state)) return false;
    this.state = state;
    this.clock = 0;
    this.onChange(state, this);
    return true;
  }

  start(text) {
    const clean = String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TEXT)
      .trim();
    if (!clean || !FLOW[this.state].includes('observing')) return false;
    this.text = clean;
    return this.#go('observing');
  }

  approve() {
    return this.state === 'waiting' && this.#go('executing');
  }
  reject() {
    return this.state === 'waiting' && this.#go('cancelled');
  }
  reset() {
    return this.state !== 'idle' && this.#go('idle');
  }

  /** 0..1 through the current automatic state */
  get progress() {
    return TIMES[this.state] ? Math.min(1, this.clock / TIMES[this.state]) : 1;
  }

  /** what is written in the window right now */
  get written() {
    if (this.state === 'executing') return this.text.slice(0, Math.floor(this.text.length * Math.min(1, this.progress * 1.2)));
    return this.state === 'verifying' || this.state === 'completed' ? this.text : '';
  }

  tick(dt) {
    if (!TIMES[this.state]) return;
    this.clock += dt;
    if (this.clock >= TIMES[this.state]) this.#go(NEXT[this.state]);
  }
}
