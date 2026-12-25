import * as THREE from 'three';
import { BODY } from './jelly.js';

const V = (...a) => new THREE.Vector3(...a);
const ease = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/** Rubber-hose arm: a tube along a quadratic curve, rebuilt whenever it moves. */
class Hose {
  constructor(material, r0 = 0.066, r1 = 0.052, segments = 28, radial = 16) {
    Object.assign(this, { r0, r1, segments, radial });
    const count = (segments + 1) * (radial + 1),
      index = [];
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * (radial + 1) + j,
          b = a + radial + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setIndex(index);
    for (const k of ['position', 'normal']) this.geometry.setAttribute(k, new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.dir = V();
  }

  set(a, b, c) {
    const P = this.geometry.attributes.position,
      N = this.geometry.attributes.normal;
    for (let i = 0, k = 0; i <= this.segments; i++) {
      const s = i / this.segments,
        q = 1 - s;
      _p.set(0, 0, 0)
        .addScaledVector(a, q * q)
        .addScaledVector(b, 2 * q * s)
        .addScaledVector(c, s * s);
      _t.set(0, 0, 0)
        .addScaledVector(a, -2 * q)
        .addScaledVector(b, 2 * q - 2 * s)
        .addScaledVector(c, 2 * s)
        .normalize();
      _x.crossVectors(FORWARD, _t);
      if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0);
      _x.normalize();
      _y.crossVectors(_t, _x);
      const r = this.r0 + (this.r1 - this.r0) * s;
      for (let j = 0; j <= this.radial; j++, k++) {
        const f = (j / this.radial) * Math.PI * 2;
        _n.copy(_x).multiplyScalar(Math.cos(f)).addScaledVector(_y, Math.sin(f));
        N.setXYZ(k, _n.x, _n.y, _n.z);
        P.setXYZ(k, _p.x + _n.x * r, _p.y + _n.y * r, _p.z + _n.z * r);
      }
    }
    P.needsUpdate = N.needsUpdate = true;
    this.dir.copy(_t);
  }
}
const FORWARD = V(0, 0, 1),
  UP = V(0, 1, 0);
const _p = V(),
  _t = V(),
  _x = V(),
  _y = V(),
  _n = V(),
  _a = V(),
  _b = V(),
  _c = V(),
  _d = V();
const _q = new THREE.Quaternion(),
  _r = new THREE.Quaternion();

/* Hand and elbow in body space for the right side (the left arm mirrors them). */
export const POSES = {
  rest: { hand: [0.76, 0.235, 0.16], elbow: [0.84, 0.46, 0.02], up: [0.12, -1, 0.25], roll: -1.2 },
  raise: { hand: [0.84, 1.18, 0.1], elbow: [1.02, 0.64, 0.06], up: [0.1, 1, 0.02], roll: 0 },
  hip: { hand: [0.6, 0.3, 0.3], elbow: [1.04, 0.32, 0.05], up: [-0.9, -0.1, 0.35], roll: 0 },
  point: { hand: [1.02, 0.62, 0.2], elbow: [0.86, 0.4, 0.1], up: [1, 0.05, 0.05], roll: 1.4, point: true },
  press: { hand: [1.16, 0.4, 0.22], elbow: [0.94, 0.62, 0.14], up: [0.75, -0.7, 0.02], roll: 1.4, point: true },
  shrug: { hand: [1.0, 0.72, 0.26], elbow: [0.92, 0.38, 0.1], up: [0.75, 0.6, 0.1], roll: 0.5 },
  cover: { hand: [0.2, 0.6, 0.72], elbow: [0.92, 0.42, 0.46], up: [-0.1, 1, -0.1], roll: Math.PI },
  hold: { hand: [0.52, 0.3, 0.86], elbow: [0.98, 0.3, 0.5], up: [-0.45, 0.85, 0.35], roll: 1.9 },
};
const copyPose = (p) => ({ hand: V(...p.hand), elbow: V(...p.elbow), up: V(...p.up), roll: p.roll, point: !!p.point });

export class Piko extends THREE.Group {
  constructor(gltf, { skin, limb, cap, ring, stem, u }) {
    super();
    this.u = u;
    this.torso = new THREE.Group();
    this.add(this.torso);

    const get = (name, material) => {
      const m = gltf.scene.getObjectByName(name),
        src = m.isMesh ? m : m.children[0];
      const g = new THREE.Mesh(src.geometry, material);
      g.position.copy(m.position);
      g.scale.copy(m.scale);
      g.quaternion.copy(m.quaternion);
      g.castShadow = true;
      return g;
    };
    this.body = get('body', skin);
    this.body.castShadow = false; // the jelly has its own, tinted shadow
    this.body.updateMatrix();
    u.uNode.value.copy(this.body.matrix);
    u.uNodeInv.value.copy(this.body.matrix).invert();
    this.torso.add(this.body);
    this.#buildButton({ cap, ring, stem });

    this.arms = [-1, 1].map((side) => {
      const hose = new Hose(limb),
        hand = new THREE.Group(),
        open = get('handOpen', limb),
        point = get('handPoint', limb);
      point.visible = false;
      hand.add(open, point);
      hand.scale.set(side, 1, 1).multiplyScalar(1.08);
      this.torso.add(hose.mesh, hand);
      return { side, hose, hand, open, point, now: copyPose(POSES.rest), pose: 'rest' };
    });

    // jelly springs: lean x, lean z, stretch
    this.lean = { x: 0, z: 0, q: 0, vx: 0, vz: 0, vq: 0 };
    this.last = { p: V(), v: V(), fresh: true };
    this.mood = { smile: 0, mouth: 0, frown: 0, wide: 1 };
    this.look = V(0, 1, 6);
    this.lookNow = V(0, 1, 6);
    this.awake = 0;
    this.blinkAt = 2;
    this.wave = 0;
    this.pressed = 0;
    this.stopped = false;
    this.settle();
  }

  /** the emergency stop: ring, stem and mushroom cap */
  #buildButton({ cap, ring, stem }) {
    const lathe = (pts, m) => {
      const o = new THREE.Mesh(
        new THREE.LatheGeometry(
          pts.map((p) => new THREE.Vector2(...p)),
          72,
        ),
        m,
      );
      o.castShadow = o.receiveShadow = true;
      return o;
    };
    const slab = (y0, x1, y1, r, n = 8) => {
      const o = [
        [0, y0],
        [x1 - r, y0],
      ];
      for (const s of [-1, 1]) {
        for (let i = 0; i <= n; i++) {
          const a = ((s < 0 ? i / n - 1 : i / n) * Math.PI) / 2;
          o.push([x1 - r + r * Math.cos(a), (s < 0 ? y0 + r : y1 - r) + r * Math.sin(a)]);
        }
      }
      return [...o, [0, y1]];
    };
    const dome = [
      [0, 0.078],
      [0.15, 0.078],
      [0.196, 0.076],
    ];
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 0.6;
      dome.push([0.2 + 0.028 * Math.cos(a), 0.104 + 0.028 * Math.sin(a)]);
    }
    for (let i = 1; i <= 22; i++) {
      const t = ((i / 22) * Math.PI) / 2;
      dome.push([0.2275 * Math.cos(t) ** 0.74, 0.1135 + 0.104 * Math.sin(t)]);
    }
    this.button = new THREE.Group();
    this.cap = lathe(dome, cap);
    this.button.add(lathe(slab(-0.02, 0.214, 0.04, 0.016), ring), lathe(slab(0.02, 0.14, 0.1, 0.01), stem), this.cap);
    this.torso.add(this.button);
  }

  /** where a point of the resting body ends up once the jelly has leaned and squashed */
  wobble(v) {
    const j = this.u.uJiggle.value,
      h = Math.min(1.2, Math.max(1e-4, v.y / 1.3)) ** 1.5,
      w = Math.sqrt(j.z);
    return v.set((v.x + j.x * h) / w, v.y * j.z, (v.z + j.y * h) / w);
  }

  setPose({ left, right }) {
    if (left) this.arms[0].pose = left;
    if (right) this.arms[1].pose = right;
  }

  setMood({ smile = 0, mouth = 0, frown = 0, wide = 1 } = {}) {
    Object.assign(this.mood, { smile, mouth, frown, wide });
  }

  /** push the jelly: direction in world space, strength around 1 */
  poke(dir, strength = 1) {
    _a.copy(dir).applyQuaternion(_q.copy(this.quaternion).invert());
    this.lean.vx += _a.x * 3.4 * strength;
    this.lean.vz += _a.z * 3.4 * strength;
    this.lean.vq -= 2.1 * strength;
  }

  /** forget the motion history, for jumps and reduced motion */
  settle() {
    Object.assign(this.lean, { x: 0, z: 0, q: 0, vx: 0, vz: 0, vq: 0 });
    this.last.fresh = true;
    for (const a of this.arms) Object.assign(a.now, copyPose(POSES[a.pose]));
    this.lookNow.copy(this.look);
    this.#apply(0);
  }

  /** `snap` skips every transition: for reduced motion and for cuts */
  update(dt, t, lit = 1, snap = false) {
    const damp = snap ? (_, b) => b : ease;
    // springs: the top lags behind whatever the feet do
    const L = this.lean,
      { p, v } = this.last;
    if (snap) Object.assign(L, { x: 0, z: 0, q: 0, vx: 0, vz: 0, vq: 0 });
    if (this.last.fresh || snap) {
      p.copy(this.position);
      v.set(0, 0, 0);
      this.last.fresh = false;
    }
    _a.copy(this.position).sub(p).divideScalar(Math.max(dt, 1e-3));
    _b.copy(_a).sub(v).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 60);
    p.copy(this.position);
    v.copy(_a);
    _b.applyQuaternion(_q.copy(this.quaternion).invert());
    const steps = Math.max(1, Math.ceil(dt / 0.008)),
      h = dt / steps;
    for (let i = 0; i < steps; i++) {
      L.vx += (-118 * L.x - 5.2 * L.vx - _b.x * 0.52) * h;
      L.vz += (-118 * L.z - 5.2 * L.vz - _b.z * 0.52) * h;
      L.vq += (-190 * L.q - 6.4 * L.vq - _b.y * 0.3) * h;
      L.x += L.vx * h;
      L.z += L.vz * h;
      L.q += L.vq * h;
    }
    L.x = THREE.MathUtils.clamp(L.x, -0.34, 0.34);
    L.z = THREE.MathUtils.clamp(L.z, -0.34, 0.34);
    L.q = THREE.MathUtils.clamp(L.q, -0.24, 0.2);

    // awake only while there is light on it
    this.awake = damp(this.awake, lit > 0.22 ? 1 : 0, lit > 0.22 ? 5 : 2.6, dt);
    this.blinkAt -= dt;
    if (this.blinkAt < -0.13) this.blinkAt = 1.8 + Math.random() * 3.6;
    const m = this.mood,
      u = this.u,
      a = this.awake;
    u.uOpen.value = this.blinkAt < 0 && a > 0.9 && !snap ? 0.08 : damp(u.uOpen.value, a > 0.5 ? 1 : 0.08, 22, dt);
    u.uSmile.value = damp(u.uSmile.value, a > 0.5 ? m.smile : -1, 13, dt);
    u.uMouth.value = damp(u.uMouth.value, a > 0.5 ? m.mouth : 0, 13, dt);
    u.uFrown.value = damp(u.uFrown.value, a > 0.5 ? m.frown : 0, 11, dt);
    u.uWide.value = damp(u.uWide.value, m.wide, 13, dt);

    // eyes lead, the body follows elsewhere
    this.lookNow.lerp(this.look, snap ? 1 : 1 - Math.exp(-7 * dt));
    _c.copy(this.lookNow).sub(this.position).applyQuaternion(_q.copy(this.quaternion).invert());
    _c.y -= BODY.EYE;
    _c.normalize();
    u.uLook.value.set(THREE.MathUtils.clamp(_c.x * 0.13, -0.085, 0.085), THREE.MathUtils.clamp(_c.y * 0.1, -0.05, 0.05) - (1 - a) * 0.02);

    for (const arm of this.arms) {
      const to = a > 0.5 || arm.pose === 'rest' ? POSES[arm.pose] : POSES.rest,
        now = arm.now,
        k = snap ? 1 : 1 - Math.exp(-9.5 * dt);
      now.hand.lerp(_a.set(...to.hand), k);
      now.elbow.lerp(_a.set(...to.elbow), k);
      now.up.lerp(_a.set(...to.up), k);
      now.roll += (to.roll - now.roll) * k;
      now.point = !!to.point;
    }
    const raised = this.arms.some((arm) => arm.pose === 'raise') && a > 0.5;
    u.uSignal.value = damp(u.uSignal.value, raised ? 3.4 + 1.1 * Math.sin(t * 3.2) : 0.9 * a, 6, dt);
    this.#apply(t);
  }

  /** the button is the one thing that works while everything is stopped. True while it is moving. */
  press(dt) {
    const to = this.stopped ? 1 : 0,
      was = this.pressed;
    this.pressed = Math.abs(was - to) < 0.004 ? to : ease(was, to, 26, dt);
    this.#button();
    return this.pressed !== was;
  }

  #button() {
    this.cap.position.y = -0.036 * this.pressed;
    this.cap.rotation.y = 0.7 * (1 - this.pressed);
    this.cap.material.emissiveIntensity = 0.55 * this.pressed;
  }

  #apply(t) {
    const j = this.u.uJiggle.value,
      L = this.lean,
      breath = Math.sin(t * 1.7) * 0.011;
    j.set(L.x, L.z, 1 + L.q + breath, 0);
    for (const arm of this.arms) {
      const s = arm.side,
        { hand, elbow, up, roll, point } = arm.now;
      const sway = arm.pose === 'raise' ? Math.sin(t * 9) * 0.07 * this.wave : 0;
      this.wobble(_a.set(s * 0.61, 0.53, 0));
      this.wobble(_c.set(s * (hand.x + sway), hand.y, hand.z));
      this.wobble(_b.set(s * elbow.x, elbow.y, elbow.z));
      arm.hose.set(_a, _b, _c);
      _d.set(s * (up.x + sway * 2.4), up.y, up.z).normalize();
      _q.setFromUnitVectors(UP, _d);
      arm.hand.position.copy(_c).addScaledVector(_d, 0.035);
      arm.hand.quaternion.copy(_q).multiply(_r.setFromAxisAngle(UP, s * roll));
      arm.open.visible = !point;
      arm.point.visible = point;
    }
    this.button.position.copy(this.wobble(_a.set(0, BODY.H - 0.03, 0)));
    this.button.rotation.set(j.y * 0.9, 0, -j.x * 0.9);
  }

  center(out) {
    return out.set(0, 0.62, 0).applyMatrix4(this.torso.matrixWorld);
  }
}
