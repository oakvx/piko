import * as THREE from 'three';

/* The lamp is the permission: Piko only sees what it lights.
   The Poly Haven model is rigid, so tools/assets.mjs cuts it into four joints and this file
   moves them with two-bone inverse kinematics. Numbers are in the model's own metres. */
const SCALE = 3.5;
const J0 = { u: 0, v: 0.0245 };
const J1 = { u: -0.28, v: 0.385 };
const J2 = { u: 0.065, v: 0.7 };
const L1 = Math.hypot(J1.u - J0.u, J1.v - J0.v);
const L2 = Math.hypot(J2.u - J1.u, J2.v - J1.v);
const A1 = Math.atan2(J1.v - J0.v, J1.u - J0.u);
const A2 = Math.atan2(J2.v - J1.v, J2.u - J1.u);
const RIM = new THREE.Vector3(-0.0176, 0.639, -0.2);
const REST_DIR = new THREE.Vector3(-0.249, -0.876, -0.414).normalize();
const BASE = 0.1; // the foot lifts the first joint
const POWER = 72;

const CONE_VERTEX = /* glsl */ `
  varying float vAlong; varying vec3 vN, vV;
  void main() {
    vAlong = uv.y; vN = normalize(normalMatrix * normal);
    vec4 m = modelViewMatrix * vec4(position, 1.); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m;
  }`;
const CONE_FRAGMENT = /* glsl */ `
  varying float vAlong; varying vec3 vN, vV; uniform vec3 uColor; uniform float uPower;
  void main() {
    float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.4), along = clamp(vAlong, 0., 1.); // on an antialiased edge it can go below zero, and pow() of that is not a number
    gl_FragColor = vec4(uColor * f * pow(along, 1.7) * uPower, 1.);
  }`;

export class Lamp extends THREE.Group {
  constructor(gltf) {
    super();
    this.color = new THREE.Color('#ffd9a0');
    this.power = 1; // 0 = off
    this.base = new THREE.Vector3(-1.9, 0, -1.6);
    this.aim = new THREE.Vector3(0, 0, 0);
    this.dir = new THREE.Vector3(0, -1, 0);
    this.head = new THREE.Vector3();

    const part = (name) => gltf.scene.getObjectByName(name);
    const joint = (name, pivot) => {
      const node = part(name);
      const g = new THREE.Group();
      g.scale.setScalar(SCALE);
      node.position.sub(pivot);
      node.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = name !== 'head';
        o.receiveShadow = name !== 'head';
        if (o.material.name.endsWith('_light')) {
          o.material = this.bulb = new THREE.MeshStandardMaterial({ color: '#fff', emissive: this.color, emissiveIntensity: 1 });
        }
      });
      g.add(node);
      this.add(g);
      return g;
    };
    const at = (p) => new THREE.Vector3(0, p.v, -p.u);
    this.lower = joint('lower', at(J0));
    this.upper = joint('upper', at(J1));
    this.shade = joint('head', at(J2));
    part('clamp')?.removeFromParent();
    this.restQuat = new THREE.Quaternion().setFromUnitVectors(REST_DIR, new THREE.Vector3(0, -1, 0));
    this.rimOffset = RIM.clone().sub(at(J2)).multiplyScalar(SCALE).applyQuaternion(this.restQuat);

    // a weighted foot, so the lamp can stand anywhere on the desk
    const profile = [
      [0, 0],
      [0.42, 0],
      [0.44, 0.02],
      [0.44, 0.05],
      [0.4, 0.085],
      [0.12, 0.105],
      [0.075, 0.13],
      [0.07, 0.2],
      [0, 0.2],
    ];
    const paint = new THREE.MeshPhysicalMaterial({ color: '#7d1a10', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    this.foot = new THREE.Mesh(
      new THREE.LatheGeometry(
        profile.map(([x, y]) => new THREE.Vector2(x, y)),
        64,
      ),
      paint,
    );
    this.foot.castShadow = this.foot.receiveShadow = true;
    this.add(this.foot);

    this.spot = new THREE.SpotLight(this.color, POWER, 14, 0.6, 0.55, 1.7);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(2048, 2048);
    this.spot.shadow.radius = 5;
    this.spot.shadow.bias = -0.0005;
    this.spot.shadow.camera.near = 0.4;

    this.coneLength = 3.1;
    const geo = new THREE.ConeGeometry(Math.tan(0.5) * this.coneLength, this.coneLength, 72, 1, true);
    geo.translate(0, -this.coneLength / 2, 0);
    this.cone = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(1, 0.76, 0.42) }, uPower: { value: 0.1 } },
        vertexShader: CONE_VERTEX,
        fragmentShader: CONE_FRAGMENT,
      }),
    );
    this.cone.renderOrder = 5;
    this.solve();
  }

  /** everything that must live in the scene, not inside the lamp's own transform */
  addTo(scene) {
    scene.add(this, this.spot, this.spot.target, this.cone);
    return this;
  }

  solve() {
    const { base, aim } = this;
    const dx = aim.x - base.x,
      dz = aim.z - base.z;
    const far = Math.max(0.001, Math.hypot(dx, dz));
    this.position.set(base.x, 0, base.z);
    this.rotation.y = Math.atan2(-dx, -dz);

    // where the head pivot should float: behind and above the point being lit
    let u = THREE.MathUtils.clamp(far - 1.5, 0.12, 2.3) / SCALE;
    let v = (2.72 - 0.16 * Math.max(0, far - 2.4) - BASE) / SCALE;
    const ou = u - J0.u,
      ov = v - J0.v;
    const reach = Math.hypot(ou, ov),
      max = (L1 + L2) * 0.985;
    if (reach > max) {
      u = J0.u + (ou * max) / reach;
      v = J0.v + (ov * max) / reach;
    }
    const d = Math.min(reach, max),
      a = Math.atan2(v - J0.v, u - J0.u);
    const k = Math.acos(THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const a1 = a + k; // the elbow stays behind, away from the light
    const eu = J0.u + Math.cos(a1) * L1,
      ev = J0.v + Math.sin(a1) * L1;
    const a2 = Math.atan2(v - ev, u - eu);

    this.lower.position.set(0, J0.v * SCALE + BASE, 0);
    this.lower.rotation.x = a1 - A1;
    this.upper.position.set(0, ev * SCALE + BASE, -eu * SCALE);
    this.upper.rotation.x = a2 - A2;
    this.shade.position.set(0, v * SCALE + BASE, -u * SCALE);

    this.updateMatrixWorld(true);
    const pivot = this.shade.getWorldPosition(_v1);
    _v2.copy(aim).sub(pivot).normalize();
    _q1.copy(this.quaternion).invert();
    const local = _v3.copy(_v2).applyQuaternion(_q1);
    _q2.setFromUnitVectors(DOWN, local);
    this.shade.quaternion.copy(_q2).multiply(this.restQuat);

    const rim = _v3.copy(this.rimOffset).applyQuaternion(_q2).applyQuaternion(this.quaternion).add(pivot);
    this.dir.copy(aim).sub(rim).normalize();
    this.head.copy(rim).addScaledVector(this.dir, 0.05);
    this.spot.position.copy(this.head);
    this.spot.target.position.copy(aim);
    this.spot.intensity = POWER * this.power;
    this.bulb.emissiveIntensity = 26 * this.power;
    this.cone.position.copy(this.head);
    this.cone.quaternion.setFromUnitVectors(DOWN, this.dir);
    this.cone.material.uniforms.uPower.value = 0.1 * this.power;
    this.cone.visible = this.power > 0.01;
    this.updateMatrixWorld(true);
  }

  /** 0..1, how much lamp light reaches a point (ignoring shadows) */
  reaches(p) {
    _v1.copy(p).sub(this.head);
    const d = _v1.length(),
      c = _v1.dot(this.dir) / d;
    const outer = Math.cos(this.spot.angle),
      inner = Math.cos(this.spot.angle * (1 - this.spot.penumbra));
    return THREE.MathUtils.smoothstep(c, outer, inner) * this.power;
  }

  /** feed the jelly, table and caustics shaders */
  sync(u) {
    u.uLampPos.value.copy(this.spot.position);
    u.uLampDir.value.copy(this.dir);
    u.uLampCol.value.copy(this.spot.color).multiplyScalar(this.spot.intensity);
    u.uLampCone.value.set(Math.cos(this.spot.angle * (1 - this.spot.penumbra)), Math.cos(this.spot.angle));
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion();
