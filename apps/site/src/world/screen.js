import * as THREE from 'three';

/* The laptop screen: a small, honest Notepad. Drawn on a canvas so the scene has no video to load. */
const W = 1024,
  H = 836;
const EMPTY = { outlines: 0, text: '', target: 0, check: 0, ghost: 0, other: 0, password: 0, power: 1 };
const FONT = 'Besley, serif';

export class LaptopScreen {
  constructor(root, labels) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.labels = labels;
    this.state = { ...EMPTY };
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: true });
    this.material.color.setScalar(0.4); // bright paper, but dimmer than the lamp
    // our own quad on top of the model's glass, so the picture never depends on its UVs
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(0.449, 0.367), this.material);
    quad.position.set(0.0002, 0.3295, -0.2056); // the glass, in the laptop's own metres
    root.add(quad);
    this.quad = quad;
    this.draw();
  }

  /** whatever the scene does not mention goes back to a plain, empty Notepad */
  set(patch) {
    let dirty = false;
    for (const [k, v] of Object.entries({ ...EMPTY, ...patch }))
      if (this.state[k] !== v) {
        this.state[k] = v;
        dirty = true;
      }
    if (dirty) this.draw();
  }

  draw() {
    const { g, state: s, labels: l } = this;
    const type = (size, w = 500) => {
      g.font = `${w} ${size}px ${FONT}`;
    };
    g.globalAlpha = 1;
    g.fillStyle = '#1d3b3a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2a4d49';
    for (let i = 0; i < 9; i++) g.fillRect(0, i * 104, W, 2);

    // another window, which Piko was never given: it stays unreadable
    const other = (x, y, w, h, back = '#0f2322', bar = '#18312f', words = '#17302e') => {
      g.fillStyle = back;
      g.fillRect(x, y, w, h);
      g.fillStyle = bar;
      g.fillRect(x, y, w, 54);
      g.fillStyle = words;
      for (let i = 0; i < 6; i++) g.fillRect(x + 34, y + 92 + i * 46, w * (0.4 + 0.42 * Math.abs(Math.sin(i * 2.4))), 18);
    };
    other(560, 60, 420, 420);

    // Notepad
    const x = 74,
      y = 150,
      w = 740,
      h = 560;
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.fillRect(x + 14, y + 16, w, h);
    g.fillStyle = '#efe6d3';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#33291c';
    g.fillRect(x, y, w, 62);
    g.fillStyle = '#f3e6cf';
    type(31, 640);
    g.textBaseline = 'middle';
    g.fillText(l.title, x + 24, y + 33);
    g.strokeStyle = '#f3e6cf';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x + w - 46, y + 20);
    g.lineTo(x + w - 24, y + 42);
    g.moveTo(x + w - 24, y + 20);
    g.lineTo(x + w - 46, y + 42);
    g.stroke();
    g.fillStyle = '#dccfb5';
    g.fillRect(x, y + 62, w, 48);
    g.fillStyle = '#4a3c29';
    type(26, 540);
    l.menu.reduce((mx, m) => {
      g.fillText(m, mx, y + 87);
      return mx + g.measureText(m).width + 38;
    }, x + 24);

    const ex = x + 22,
      ey = y + 128,
      ew = w - 44,
      eh = h - 150;
    g.fillStyle = '#fffaf0';
    g.fillRect(ex, ey, ew, eh);
    if (s.password) {
      g.fillStyle = '#4a3c29';
      type(30, 560);
      g.fillText(l.password, ex + 34, ey + 70);
      g.strokeStyle = '#8b775a';
      g.lineWidth = 3;
      g.strokeRect(ex + 34, ey + 104, 420, 66);
      g.fillStyle = '#2a2015';
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.arc(ex + 66 + i * 34, ey + 137, 9, 0, 7);
        g.fill();
      }
    } else if (s.text) {
      g.fillStyle = '#1a120a';
      type(50, 620);
      g.fillText(s.text, ex + 28, ey + 58);
    } else {
      g.fillStyle = '#1a120a';
      g.fillRect(ex + 28, ey + 32, 4, 50);
    }

    // what Windows tells Piko about this window: a box and a name for every control
    const tag = (bx, by, bw, bh, name, side, back, ink, line) => {
      g.strokeStyle = back;
      g.lineWidth = line;
      g.strokeRect(bx, by, bw, bh);
      type(25, 680);
      const tw = g.measureText(name).width + 26,
        tx = side === 'right' ? bx + bw : bx - line / 2,
        ty = side === 'above' ? by - 38 : side === 'below' ? by + bh : by;
      g.fillStyle = back;
      g.fillRect(tx, ty, tw, 38);
      g.fillStyle = ink;
      g.fillText(name, tx + 13, ty + 20);
    };
    if (s.outlines > 0) {
      g.globalAlpha = s.outlines;
      tag(x + 12, y + 67, 380, 38, l.tagMenu, 'right', '#d2670e', '#fff4df', 6);
      if (!s.target) tag(ex + 4, ey + 4, ew - 8, eh - 8, l.tagEdit, 'below', '#d2670e', '#fff4df', 6);
      tag(x + w - 58, y + 8, 48, 46, l.tagClose, 'above', '#d2670e', '#fff4df', 6);
      g.globalAlpha = 1;
    }
    // the one it is asking about
    if (s.target > 0) {
      g.globalAlpha = s.target;
      tag(ex, ey, ew, eh, l.tagEdit, 'below', '#f2a31f', '#1a0a03', 12);
      g.globalAlpha = 1;
    }
    if (s.check > 0) {
      g.globalAlpha = s.check;
      g.strokeStyle = g.fillStyle = '#1a0a03';
      g.lineWidth = 12;
      g.strokeRect(ex, ey, ew, eh);
      g.beginPath();
      g.arc(ex + ew - 66, ey + eh - 66, 42, 0, 7);
      g.fill();
      g.strokeStyle = '#ffcf5c';
      g.lineWidth = 11;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(ex + ew - 86, ey + eh - 66);
      g.lineTo(ex + ew - 71, ey + eh - 50);
      g.lineTo(ex + ew - 45, ey + eh - 82);
      g.stroke();
      g.lineCap = 'butt';
      g.globalAlpha = 1;
    }
    if (s.ghost > 0) {
      // a button the planner made up
      g.globalAlpha = s.ghost;
      g.setLineDash([16, 12]);
      g.strokeStyle = '#c3281b';
      g.lineWidth = 6;
      g.strokeRect(ex + 60, ey + 150, 300, 84);
      g.setLineDash([]);
      g.fillStyle = '#c3281b';
      type(32, 640);
      g.fillText(l.ghost, ex + 92, ey + 194);
      g.globalAlpha = 1;
    }
    if (s.other > 0) {
      g.globalAlpha = s.other;
      other(150, 210, 780, 480, '#b9ad97', '#5b6f6b', '#8f8470');
      g.globalAlpha = 1;
    }
    if (s.power < 1) {
      g.fillStyle = `rgba(4,8,8,${1 - s.power})`;
      g.fillRect(0, 0, W, H);
    }
    this.texture.needsUpdate = true;
  }
}
