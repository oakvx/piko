import * as THREE from 'three';

/* The night outside. One shader draws the window behind the desk: blurred city lights, some of
   which go on and off. A second, simpler scene is baked into the reflections of everything shiny. */
const HASH = /* glsl */ `
  float h1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec2 h2(vec2 p) { float n = h1(p); return vec2(n, h1(p + n + 7.1)); }`;

const CITY = /* glsl */ `
  varying vec2 vP; uniform float uTime, uNight; ${HASH}
  // Lights that far away all blur to the same size, and they stand in rows because they are windows.
  // One row of buildings: how tall, which windows are lit, one soft disc for each.
  vec4 block(vec2 p, float seed, float wide, float low, float tall, vec2 gap, float r, float lit) {
    float b = floor(p.x / wide), top = 0., here = 0.; vec3 c = vec3(0.);
    for (int i = -1; i <= 1; i++) {
      float n = b + float(i), h = h1(vec2(n, seed)), w = wide * (.34 + .2 * h1(vec2(n, seed + 3.))), x = p.x - (n + .5) * wide - (h - .5) * wide * .3;
      float roof = low + tall * h * h, side = (1. - smoothstep(-r, r, abs(x) - w)) * (1. - smoothstep(-r, r, p.y - roof));
      here = max(here, side);
      vec2 g = vec2(x, p.y - roof) / gap, id = floor(g);
      vec3 lamp = mix(vec3(1., .66, .34), vec3(.80, .88, 1.), step(.74, h1(vec2(n, seed + 5.))));
      for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
        vec2 q = id + vec2(k, j), o = (q + .5) * gap;
        if (abs(o.x) > w - r * .4 || o.y > -gap.y * .3) continue;
        float t = h1(q * 1.7 + n * 13.1 + seed), on = step(t, lit * (.35 + 1.3 * h1(vec2(n, seed + 8.))));
        on *= t > .028 ? 1. : smoothstep(-.1, .1, sin(uTime * .13 + n * 5. + q.y)); // somebody goes to bed
        float d = length(vec2(x, p.y - roof) - o) / r;
        c += lamp * on * (1. - smoothstep(.80, 1., d)) * (.35 + .65 * h1(q + n + 2.7));
      }
    }
    return vec4(c, here);
  }
  void main() {
    vec2 p = vP;
    vec3 sky = mix(vec3(.052, .040, .034), vec3(.008, .012, .020), smoothstep(-2.6, 3.2, p.y));
    vec4 far = block(p + vec2(.7, 0.), 11., 1.9, -.9, 2.7, vec2(.175, .21), .072, .34);
    vec4 near = block(p, 4., 3.3, -2.3, 4.4, vec2(.245, .30), .096, .36);
    vec3 c = mix(sky, vec3(.017, .017, .021), far.a * .8) + far.rgb * .10;
    c = mix(c, vec3(.007, .008, .011), near.a * .94) + near.rgb * .23;
    gl_FragColor = vec4(c * uNight, 1.);
  }`;

export function buildWindow() {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uNight: { value: 1 } };
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(56, 9),
    new THREE.ShaderMaterial({
      uniforms,
      depthWrite: false,
      vertexShader:
        'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: CITY,
    }),
  );
  group.add(glass);
  const frame = new THREE.MeshStandardMaterial({ color: '#15130f', roughness: 0.7 });
  for (let i = -9; i <= 9; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(i % 2 ? 0.14 : 0.26, 9, 0.24), frame);
    bar.position.set(i * 3.1, 0, 0.1);
    group.add(bar);
  }
  for (const y of [-2.75, 1.9]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(56, 0.2, 0.26), frame);
    bar.position.set(0, y, 0.1);
    group.add(bar);
  }
  group.position.set(0, 2.6, -9.6);
  return { group, uniforms };
}

/** What glossy things reflect: a dark room, a tall window behind the viewer, a faint one ahead. */
export function buildEnvironment(renderer) {
  const s = new THREE.Scene();
  const glow = (color, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide });
  s.add(
    new THREE.Mesh(
      new THREE.BoxGeometry(30, 16, 30),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#14120f').multiplyScalar(0.42), side: THREE.BackSide }),
    ),
  );
  const pane = (x, y, z, w, h, ry, m) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    s.add(o);
  };
  const cool = glow('#a9c4e6', 5.2),
    far = glow('#5d7fa8', 0.7),
    warm = glow('#ffb765', 1.6);
  // four panes with a gap between them: the classic highlight on anything wobbly
  for (const [dx, dy] of [
    [-1.35, 1.7],
    [1.35, 1.7],
    [-1.35, -1.7],
    [1.35, -1.7],
  ])
    pane(8.5 + dx * 0.72, 5 + dy, 11 - dx * 0.7, 2.3, 3, Math.PI + 0.78, cool);
  pane(0, 2.5, -14, 24, 6, 0, far);
  pane(-13, 4, 2, 2.2, 1.4, Math.PI / 2, warm);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0.012, 0.1, 60);
  pmrem.dispose();
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return rt.texture;
}

/** Dust that only exists where the lamp shines. */
export function buildDust(count = 900) {
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3),
    s = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    p.set([(Math.random() - 0.5) * 5.4, Math.random() * 3.1, (Math.random() - 0.5) * 4.4], i * 3);
    s.set([Math.random(), Math.random(), Math.random()], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(s, 3));
  const uniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uSize: { value: 7 },
    uLampPos: { value: new THREE.Vector3() },
    uLampDir: { value: new THREE.Vector3(0, -1, 0) },
    uLampCone: { value: new THREE.Vector2(0.96, 0.83) },
    uPower: { value: 1 },
  };
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
      attribute vec3 aSeed; uniform float uTime, uSize, uPower; uniform vec3 uCenter, uLampPos, uLampDir; uniform vec2 uLampCone; varying float vA;
      void main() {
        vec3 span = vec3(5.4, 3.1, 4.4), drift = vec3(sin(uTime * .11 + aSeed.x * 40.), -uTime * .035 * (.4 + aSeed.y), cos(uTime * .09 + aSeed.z * 40.)) * vec3(.35, 1., .35);
        vec3 w = position + drift; w.y = mod(w.y, span.y); w.x += uCenter.x; w.z += uCenter.z;
        vec3 l = w - uLampPos; float d = length(l), cone = smoothstep(uLampCone.y, uLampCone.x, dot(l / d, uLampDir));
        vec4 m = modelViewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * m;
        gl_PointSize = uSize * (.5 + 1.3 * aSeed.x * aSeed.x) * (6. / -m.z);
        vA = cone * uPower * (2.4 / (1. + d * d)) * (.35 + .65 * sin(uTime * (.5 + aSeed.y) + aSeed.z * 30.) * .5 + .3);
      }`,
      fragmentShader:
        'varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .82, .55) * vA * (1. - smoothstep(.1, 1., d)), 1.); }',
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 6;
  return { points, uniforms };
}

/** Rings of light that leave the megaphone while Piko shouts. */
export function buildWaves(n = 5) {
  const group = new THREE.Group();
  const rings = Array.from({ length: n }, () => {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.013, 10, 96),
      new THREE.MeshBasicMaterial({ color: '#ffc163', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    m.renderOrder = 7;
    group.add(m);
    return m;
  });
  let force = 0;
  return {
    group,
    update(t, dt, want, snap) {
      force += (want - force) * (snap ? 1 : 1 - Math.exp(-6 * dt));
      group.visible = force > 0.01;
      rings.forEach((m, i) => {
        const k = (t * 0.85 + i / n) % 1,
          r = 0.42 + k * 0.45;
        m.position.z = k * 1.15;
        m.scale.set(r, r, 1.4);
        m.material.opacity = force * Math.sin(Math.min(1, k * 5) * Math.PI * 0.5) * (1 - k) ** 2 * 0.8;
      });
    },
  };
}
