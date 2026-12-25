import * as THREE from 'three';

/* A tiny game on the old television. Coach watches it and speaks; it never touches the pad. */
const W = 256,
  H = 208;

export class TvScreen {
  constructor(root, labels) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = THREE.NearestFilter;
    this.labels = labels;
    this.on = 0;
    this.want = 0;
    this.last = -1;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(0.372, 0.296, 16, 12), this.material);
    const p = this.quad.geometry.attributes.position; // slightly bulging glass
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.014 * (1 - (p.getX(i) / 0.186) ** 2 * 0.6 - (p.getY(i) / 0.148) ** 2 * 0.4));
    this.quad.position.set(-0.085, 0.252, 0.196);
    root.add(this.quad);
    this.light = new THREE.PointLight('#9fd0b0', 0, 5, 1.8);
    this.light.position.set(-0.08, 0.25, 0.5);
    root.add(this.light);
  }

  update(t, dt, snap) {
    const was = this.on;
    this.on += (this.want - this.on) * (snap ? 1 : 1 - Math.exp(-5 * dt));
    this.light.intensity = 2.2 * this.on;
    const f = Math.floor(t * 12);
    if (f === this.last && this.on === was) return;
    this.last = f;
    const { g } = this,
      k = this.on;
    g.fillStyle = '#04120c';
    g.fillRect(0, 0, W, H);
    if (k > 0.03) {
      g.globalAlpha = k;
      g.fillStyle = '#0c3a27';
      g.fillRect(0, 168, W, 40);
      const s = (t * 46) % 160;
      g.fillStyle = '#7fe0a0';
      for (let i = -1; i < 4; i++) g.fillRect(i * 80 - (s % 80), 168, 46, 5);
      const x = 190 - ((t * 46) % 190),
        jump = Math.max(0, 1 - Math.abs((x - 74) / 40)) * 48;
      g.fillStyle = '#ffd36a';
      g.fillRect(x + 20, 146, 14, 22);
      g.fillStyle = '#f2a31f';
      g.fillRect(58, 142 - jump, 24, 26);
      g.fillStyle = '#e0261c';
      g.fillRect(64, 136 - jump, 12, 6);
      g.fillStyle = '#1a0a03';
      g.fillRect(65, 150 - jump, 4, 6);
      g.fillRect(74, 150 - jump, 4, 6);
      g.fillStyle = '#cfeedd';
      g.font = '700 17px "Recursive Variable", sans-serif';
      g.fillText(this.labels.tip, 16, 32);
      g.globalAlpha = 0.18;
      g.fillStyle = '#000';
      for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 2);
      g.globalAlpha = 1;
    }
    this.texture.needsUpdate = true;
  }
}
