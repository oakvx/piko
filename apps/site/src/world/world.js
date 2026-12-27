import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  BloomEffect,
  DepthOfFieldEffect,
  Effect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  BlendFunction,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { bodyVolume, Caustics, jellyMaterial, jellyUniforms } from './jelly.js';
import { Lamp } from './lamp.js';
import { Piko } from './piko.js';
import { Governor, guess, LEVELS } from './quality.js';
import { buildDust, buildEnvironment, buildWaves, buildWindow } from './room.js';
import { LaptopScreen } from './screen.js';
import { INDEX, PROPS, STATIONS } from './stations.js';
import { TvScreen } from './tv.js';

/** Honey. absorb = how much each channel is eaten per 10 cm, scatter = what the lamp wakes up inside. */
export const HONEY = { absorb: [0.1, 0.95, 4.4], scatter: [0.085, 0.038, 0.0055], ambient: '#2a2620', eye: '#1a0a03' };

/** One pixel that is not a number, and bloom spreads it over the whole screen. This stops it first.
    It looks at the bits, because a compiler may decide that comparing a number with itself is pointless. */
class Guard extends Effect {
  constructor() {
    super(
      'Guard',
      /* glsl */ `void mainImage(const in vec4 c, const in vec2 uv, out vec4 o) {
        bvec3 bad = equal(floatBitsToUint(c.rgb) & uvec3(0x7f800000u), uvec3(0x7f800000u));
        o = vec4(bad.x ? 0. : c.r, bad.y ? 0. : c.g, bad.z ? 0. : c.b, 1.);
      }`,
      { blendFunction: BlendFunction.SRC },
    );
  }
}

const { lerp, clamp, smoothstep, damp } = THREE.MathUtils;
const SPOOLS = ['filmstrip_projector_8mm_spool_feed', 'filmstrip_projector_8mm_spool_takeup'];
const V = (a) => new THREE.Vector3(...a);
const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);

export class World {
  constructor(canvas, { labels, quality = null, reduced = false, tooSlow = () => {} } = {}) {
    this.canvas = canvas;
    this.labels = labels;
    this.reduced = reduced;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.level = guess(this.renderer.getContext(), quality);
    this.governor = new Governor(this.level, quality === null ? 3 : this.level, (l) => (l < 0 ? tooSlow() : this.setLevel(l)));
    this.auto = quality === null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070605');
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.2, 60);
    this.time = 0;
    this.props = {};
    this.redraw = 3;
    this.intro = 2.8; // seconds the lamp takes its time to find Piko
    this.at = 0; // station, as a float
    this.goal = 0;
    this.view = { x: 0 };
    this.pointer = { x: 0, y: 0, active: 0 };
    this.light = { on: 0, want: 0, flicker: 0 };
    this.aim = new THREE.Vector3();
    this.stages = {}; // per-section overrides set by the page: at, yaw, look, pose, mood, lamp, cam, screen…
    this.near = 0;
    this.hop = 0;
    this.sway = { x: 0, y: 0 };
    this.cam = { at: V(STATIONS[0].cam.at), to: V(STATIONS[0].cam.to), fov: STATIONS[0].cam.fov };
    this.stopped = false;
    this.proof = 0; // seconds of full light so far, until the picture has been looked at once
    this.tooSlow = tooSlow;
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  }

  async load(onProgress = () => {}) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const root = document.documentElement.dataset.root ?? '/';
    const files = {
      piko: 'piko',
      desk: 'metal_office_desk',
      lamp: 'desk_lamp_arm_01',
      laptop: 'classic_laptop',
      notepads: 'office_notepads',
      plant: 'potted_plant_04',
      sign: 'WetFloorSign_01',
      mousetrap: 'mousetrap',
      projector: 'filmstrip_projector_8mm',
      books: 'book_encyclopedia_set_01',
      tv: 'Television_01',
      gamepad: 'gamepad',
      megaphone: 'Megaphone_01',
      spoon: 'wooden_spoon',
      duck: 'rubber_duck_toy',
    };
    let done = 0;
    const names = Object.keys(files),
      first = ['piko', 'desk', 'lamp', 'laptop', 'notepads', 'plant', 'sign'];
    const get = async (n) => {
      const g = await loader.loadAsync(`${root}models/${files[n]}.glb`);
      onProgress(++done / first.length);
      return g;
    };
    const gltf = Object.fromEntries(await Promise.all(first.map(async (n) => [n, await get(n)])));
    this.#build(gltf);
    // the rest of the desk arrives while the visitor is still reading the first screen
    this.rest = Promise.all(names.filter((n) => !first.includes(n)).map(async (n) => this.#prop(n, await get(n))));
    return this;
  }

  #build(gltf) {
    const { scene, renderer } = this,
      P = THREE.MeshPhysicalMaterial,
      S = THREE.MeshStandardMaterial;
    scene.environment = buildEnvironment(renderer);
    scene.environmentIntensity = 0.55;

    this.lamp = new Lamp(gltf.lamp).addTo(scene); // first spot light in the scene: the shaders count on it
    this.u = jellyUniforms(bodyVolume());
    this.u.uAbsorb.value.set(...HONEY.absorb);
    this.u.uScatter.value.set(...HONEY.scatter);
    this.u.uAmbient.value.set(HONEY.ambient);
    this.u.uEye.value.set(HONEY.eye);
    this.caustics = new Caustics(this.u);

    const moon = new THREE.SpotLight('#8fb0d8', 60, 30, 0.7, 0.9, 1.5);
    moon.position.set(6, 6.5, -8);
    moon.target.position.set(0, 0, 0);
    this.moon = moon;
    const fill = new THREE.DirectionalLight('#b9c8e2', 0.14);
    fill.position.set(3, 3, 7);
    scene.add(moon, moon.target, fill);

    this.city = buildWindow();
    scene.add(this.city.group);
    this.dust = buildDust();
    scene.add(this.dust.points);

    const desk = gltf.desk.scene;
    desk.scale.setScalar(10);
    desk.position.set(0, -7.875, -1.2);
    this.#dress(desk);
    this.#matte(desk, 0.74); // no hard little moon on the desk top
    scene.add(desk);
    for (const n of ['laptop', 'notepads', 'plant', 'sign']) this.#prop(n, gltf[n]);

    const q = LEVELS[this.level];
    const skin = jellyMaterial(this.u, { body: true, steps: q.steps, samples: q.samples });
    const limb = jellyMaterial(this.u, { body: false, samples: 3 });
    this.piko = new Piko(gltf.piko, {
      u: this.u,
      skin,
      limb,
      cap: new P({
        color: '#d4150f',
        roughness: 0.24,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.6,
        emissive: '#ff2a12',
        emissiveIntensity: 0,
      }),
      ring: new P({ color: '#e8dcc0', roughness: 0.45, clearcoat: 0.3 }),
      stem: new S({ color: '#141210' }),
    });
    scene.add(this.piko);
    this.resize();
    this.#step(1 / 60, true);
    this.aim.set(-3.7, 0, 1.6); // the light starts on an empty corner of the desk
  }

  #dress(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      this.caustics.receive(o.material);
    });
  }

  #matte(root, roughness) {
    root.traverse((o) => {
      if (o.isMesh) Object.assign(o.material, { roughnessMap: null, roughness, needsUpdate: true });
    });
  }

  #prop(name, gltf) {
    const p = PROPS[name],
      g = gltf.scene;
    g.scale.setScalar(p.scale);
    g.position.set(...p.at);
    g.rotation.y = p.ry;
    this.#dress(g);
    this.scene.add(g);
    this.props[name] = g;
    if (name === 'laptop') {
      this.screen = new LaptopScreen(g, this.labels.screen);
      this.glow = new THREE.PointLight('#cfe6d2', 2.2, 6, 1.7);
      this.glow.position.set(0, 0.33, 0.12);
      g.add(this.glow);
    }
    if (name === 'tv') this.tv = new TvScreen(g, this.labels.tv);
    const flat = { sign: 0.62 }[name];
    if (flat) this.#matte(g, flat);
    if (name === 'megaphone') {
      // the bell opens towards -x in the model
      this.waves = buildWaves();
      const dir = new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.ry);
      this.waves.group.position.set(...p.at).addScaledVector(dir, 0.21 * p.scale);
      this.waves.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      this.scene.add(this.waves.group);
    }
    if (name === 'spoon') g.rotation.set(0.05, p.ry, 0);
    return g;
  }

  /* ---- size and finish ------------------------------------------------------------------ */
  setLevel(level) {
    this.level = level;
    this.proof = 0;
    this.composer?.dispose();
    this.composer = null;
    this.resize();
  }

  resize() {
    const q = LEVELS[this.level],
      w = this.canvas.clientWidth || innerWidth,
      h = this.canvas.clientHeight || innerHeight,
      r = this.renderer;
    this.w = w;
    this.h = h;
    this.portrait = w / h < 1.25; // the scene has the screen to itself: no room to leave for words
    r.setPixelRatio(Math.min(devicePixelRatio || 1, q.dpr));
    r.setSize(w, h, false);
    r.transmissionResolutionScale = q.transmission;
    this.camera.aspect = w / h;
    if (this.lamp && this.lamp.spot.shadow.mapSize.x !== q.shadow) {
      this.lamp.spot.shadow.mapSize.set(q.shadow, q.shadow);
      this.lamp.spot.shadow.map?.dispose();
      this.lamp.spot.shadow.map = null;
    }
    if (this.dust) {
      this.dust.points.geometry.setDrawRange(0, q.dust);
      this.dust.uniforms.uSize.value = 5.5 * r.getPixelRatio() * (h / 900);
    }
    if (!q.post) {
      r.toneMapping = THREE.ACESFilmicToneMapping;
      this.composer = null;
      return;
    }
    r.toneMapping = THREE.NoToneMapping;
    if (!this.composer) this.#compose(q);
    this.composer.setSize(w, h, false);
  }

  #compose(q) {
    const c = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: q.msaa });
    c.addPass(new RenderPass(this.scene, this.camera));
    if (q.ao) {
      const ao = new N8AOPostPass(this.scene, this.camera, this.w, this.h);
      Object.assign(ao.configuration, {
        aoRadius: 0.55,
        distanceFalloff: 0.6,
        intensity: 2.1,
        aoSamples: 12,
        denoiseSamples: 6,
        denoiseRadius: 10,
        halfRes: true,
        depthAwareUpsampling: true,
      });
      c.addPass(ao);
    }
    c.addPass(new EffectPass(this.camera, new Guard()));
    this.dof = null;
    if (q.dof) {
      this.dof = new DepthOfFieldEffect(this.camera, {
        worldFocusDistance: 7,
        worldFocusRange: 2.6,
        bokehScale: 3,
        resolutionScale: q.dof,
      });
      c.addPass(new EffectPass(this.camera, this.dof));
    }
    const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true });
    grain.blendMode.opacity.value = 0.09;
    c.addPass(
      new EffectPass(
        this.camera,
        new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.92, luminanceSmoothing: 0.2, intensity: 0.5, radius: 0.7 }),
        new VignetteEffect({ offset: 0.28, darkness: 0.62 }),
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
        grain,
        new SMAAEffect(),
      ),
    );
    this.composer = c;
  }

  /* ---- the walk along the desk ----------------------------------------------------------
     Scroll and the page's own buttons only say where things should be. Everything eases there,
     and Piko gets there by hopping. */
  #place(dt, snap) {
    const i = clamp(Math.floor(this.at), 0, STATIONS.length - 1),
      j = Math.min(i + 1, STATIONS.length - 1),
      k = ease(this.at - i);
    const a = STATIONS[i],
      b = STATIONS[j],
      near = k < 0.5 ? i : j,
      act = this.stages[near] ?? {},
      on = STATIONS[near];
    this.near = near;
    const mix = (out, get, over) => (over ? out.set(...over) : out.set(...get(a)).lerp(_w.set(...get(b)), k));
    const blend = (rate) => (snap ? 1 : 1 - Math.exp(-rate * dt));
    const P = this.piko;

    // Piko: the hops come from the distance covered, so it always lands
    mix(_a, (s) => s.piko.at, act.at);
    _b.copy(_a).sub(P.position).setY(0);
    const step = _b.multiplyScalar(blend(3.6)),
      travelled = step.length(),
      speed = snap ? 0 : travelled / Math.max(dt, 1e-3);
    P.position.x += step.x;
    P.position.z += step.z;
    this.hop += travelled / 1.05;
    P.position.y = Math.abs(Math.sin(this.hop * Math.PI)) * 0.36 * smoothstep(speed, 0.15, 2.2);
    const facing = clamp(Math.atan2(step.x, step.z), -1.1, 1.1),
      yaw = act.yaw ?? on.piko.yaw;
    const turn = lerp(yaw, facing, smoothstep(speed, 0.5, 2.5));
    P.rotation.y = snap ? yaw : damp(P.rotation.y, turn, 7, dt);

    // camera
    const c = this.cam;
    mix(_a, (s) => s.cam.at, act.cam?.at);
    mix(_b, (s) => s.cam.to, act.cam?.to);
    const walk = _c.set(...a.piko.at).distanceTo(_w.set(...b.piko.at)),
      lift = act.cam ? 0 : Math.sin(k * Math.PI) * clamp(walk * 0.32, 0, 3.2);
    _a.z += lift;
    _a.y += lift * 0.22;
    const fit = this.portrait ? clamp(1.12 / (this.w / this.h), 1, 1.5) : clamp(1.68 / (this.w / this.h), 1, 1.35); // step back on narrow screens
    _a.sub(_b).multiplyScalar(fit).add(_b);
    c.at.lerp(_a, blend(3.8));
    c.to.lerp(_b, blend(3.8));
    c.fov = lerp(c.fov, lerp(a.cam.fov, b.cam.fov, k), blend(3.8));
    const calm = this.reduced || this.stopped ? 0 : 1,
      cam = this.camera;
    this.sway.x = damp(this.sway.x, this.pointer.x * this.pointer.active * 0.3 * calm, 3, dt);
    this.sway.y = damp(this.sway.y, this.pointer.y * this.pointer.active * 0.14 * calm, 3, dt);
    cam.position.copy(c.at);
    cam.position.x += this.sway.x + Math.sin(this.time * 0.23) * 0.03 * calm;
    cam.position.y += this.sway.y + Math.sin(this.time * 0.31) * 0.02 * calm;
    cam.lookAt(c.to);
    cam.fov = c.fov;

    // leave room for the words
    const shift = (s) => (this.portrait ? 0 : s.side === 'left' ? 0.185 : -0.185);
    this.view.x = snap ? shift(on) : damp(this.view.x, lerp(shift(a), shift(b), k), 5, dt);
    cam.setViewOffset(this.w, this.h, -this.view.x * this.w, 0, this.w, this.h);
    cam.updateMatrixWorld();

    // lamp: its foot slides along the back of the desk, its light goes where the visitor points
    this.lamp.base.lerp(
      mix(_a, (s) => s.lamp.base, act.lamp?.base),
      blend(3.4),
    );
    mix(_c, (s) => s.lamp.aim, act.lamp?.aim);
    const free = near === 0;
    this.intro = this.pointer.active > 0.2 ? 0 : Math.max(0, this.intro - dt * this.light.want);
    if (this.pointer.active > 0.01 && !this.reduced && !this.stopped) {
      const hit = this.#onDesk(this.pointer.x, this.pointer.y);
      if (hit) {
        hit
          .sub(_c)
          .clampLength(0, free ? 3.4 : 1.5)
          .multiplyScalar((free ? 1 : 0.16) * this.pointer.active);
        _c.add(hit);
      }
    }
    this.aim.lerp(_c, blend(this.intro > 0 ? 1.5 : free ? 6.5 : 4));
    this.lamp.aim.copy(this.aim);
    this.focusRange = act.focus ?? lerp(a.focus, b.focus, k);
    return { act, on, free };
  }

  #onDesk(x, y) {
    this.ray.setFromCamera(_v2.set(x, y), this.camera);
    const hit = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    return hit && hit.z > -4.5 ? hit : null;
  }

  /* ---- things the page can ask for ------------------------------------------------------ */
  switchLight(on) {
    if (this.light.want === (on ? 1 : 0)) return;
    this.light.want = on ? 1 : 0;
    this.light.flicker = on && !this.reduced ? 0.55 : 0;
  }

  setStopped(stopped) {
    this.stopped = stopped;
    this.piko.stopped = stopped;
    this.redraw = 3;
    if (!stopped && !this.reduced) this.piko.poke(new THREE.Vector3(0, 0, 1), 0.7);
  }

  poke(x = 0, strength = 1) {
    if (!this.stopped && !this.reduced) this.piko.poke(_a.set(x, 0, -0.6), strength);
  }

  /** what is under the pointer: 'button', 'piko' or null */
  pick(x, y) {
    if (!this.piko) return null;
    this.ray.setFromCamera(_v2.set(x, y), this.camera);
    const o = this.piko.torso.localToWorld(_a.set(0, 1.36, 0));
    if (this.ray.ray.distanceToPoint(o) < 0.27) return 'button';
    return this.ray.ray.distanceToPoint(this.piko.center(_a)) < 0.66 ? 'piko' : null;
  }

  /** screen position (css pixels) of a point on Piko, for labels that follow it */
  project(y = 1.55, x = 0) {
    this.piko.torso.localToWorld(_a.set(x, y, 0)).project(this.camera);
    return { x: (_a.x * 0.5 + 0.5) * this.w, y: (-_a.y * 0.5 + 0.5) * this.h };
  }

  /** where the lamp's light lands, in css pixels */
  lampOnScreen() {
    _a.copy(this.aim).setY(0.6).project(this.camera);
    return { x: (_a.x * 0.5 + 0.5) * this.w, y: (-_a.y * 0.5 + 0.5) * this.h };
  }

  /* ---- one frame ------------------------------------------------------------------------ */
  /** Moves the scene on by `dt` seconds. Returns false when nothing changed and there is nothing to draw. */
  update(dt) {
    const real = Math.min(dt, 0.05),
      near = Math.round(this.goal);
    if (this.stopped) {
      // the red button is down: only the button itself moves, and the view follows the reader in cuts
      const cut = near !== this.near;
      if (cut) this.at = near;
      this.#step(cut ? real : 0, cut);
      return this.piko.press(real) || cut || this.#changed();
    }
    if (this.reduced) {
      this.at = near;
      this.#step(real, true);
      return this.piko.press(real) || this.#changed();
    }
    this.time += real;
    this.at = damp(this.at, this.goal, 6, real);
    this.#step(real, false);
    this.piko.press(real);
    return true;
  }

  /** for still scenes: draw again only if somebody asked for something different */
  #changed() {
    const key = `${this.near}|${JSON.stringify(this.stages[this.near] ?? {})}|${this.lamp.power.toFixed(3)}|${this.w}x${this.h}|${this.level}|${Object.keys(this.props).length}`;
    if (key !== this.key) {
      this.key = key;
      this.redraw = 3;
    }
    return this.redraw-- > 0;
  }

  #step(dt, snap) {
    const { act, on, free } = this.#place(dt, snap),
      P = this.piko,
      still = snap || this.stopped;

    const L = this.light,
      want = act.dark ? 0 : L.want;
    L.flicker = Math.max(0, L.flicker - dt);
    L.on = snap ? want : damp(L.on, want, want ? 14 : 20, dt);
    const flick = L.flicker > 0 && !still ? (Math.sin(L.flicker * 61) * Math.sin(L.flicker * 23) > 0.05 ? 0.12 : 0.9) : 1;
    if (dt > 0) this.lamp.power = L.on * flick;
    this.lamp.solve();
    this.lamp.sync(this.u);

    P.updateMatrixWorld(true);
    this.lit = this.lamp.reaches(P.center(_a));
    if (act.look) P.look.set(...act.look);
    else if (this.pointer.active > 0.5 && !still) P.look.set(this.pointer.x * 4 + this.camera.position.x, this.pointer.y * 2 + 1.2, 5);
    else P.look.set(...on.look);
    P.setPose({ left: act.left ?? 'rest', right: act.right ?? 'rest' });
    P.setMood(act.mood);
    P.wave = still ? 0 : damp(P.wave, act.wave ? 1 : 0, 5, dt);
    if (act.shout && !still) P.lean.vq += Math.sin(this.time * 41) * 0.5;
    P.update(dt, this.time, free ? this.lit : this.lamp.power, snap);
    P.updateMatrixWorld(true);
    this.u.uToBody.value.copy(P.torso.matrixWorld).invert();

    this.screen?.set(act.screen ?? {});
    this.waves?.update(this.time, dt, act.shout ? 1 : 0, snap);
    if (this.tv) {
      this.tv.want = act.tv ? 1 : 0;
      this.tv.update(this.time, dt, snap);
    }
    const { spoon, megaphone, projector } = this.props;
    if (spoon) spoon.visible = this.at > INDEX.home - 0.45;
    if (megaphone) megaphone.visible = this.at > INDEX.what - 0.3 && this.at < INDEX.get - 0.4; // only a dark lump from the first seat
    if (projector && act.film && !still)
      for (const n of SPOOLS) {
        const o = projector.getObjectByName(n);
        if (o) o.rotation.x += dt * 1.4;
      }

    this.city.uniforms.uTime.value = this.time;
    const d = this.dust.uniforms;
    d.uTime.value = this.time;
    d.uCenter.value.set(this.lamp.aim.x, 0, this.lamp.aim.z);
    d.uLampPos.value.copy(this.u.uLampPos.value);
    d.uLampDir.value.copy(this.u.uLampDir.value);
    d.uLampCone.value.copy(this.u.uLampCone.value);
    d.uPower.value = this.lamp.power;
    const follow = (now, to, k) => (snap ? to : damp(now, to, k, dt));
    this.moon.target.position.x = follow(this.moon.target.position.x, P.position.x, 3);
    if (this.dof) {
      const c = this.dof.cocMaterial;
      c.worldFocusDistance = follow(c.worldFocusDistance, this.camera.position.distanceTo(P.center(_a)), 6);
      c.worldFocusRange = follow(c.worldFocusRange, this.focusRange, 4);
    }
  }

  render(dt = 0.016) {
    if (this.lamp.power > 0.02) this.caustics.render(this.renderer);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (this.proof !== null) this.#prove(dt);
  }

  /** The lamp is on: is there anything to see? If a graphics card draws only black, try without effects, then give up. */
  #prove(dt) {
    if (this.lamp.power < 0.9) return;
    this.proof += Math.min(dt, 0.1);
    if (this.proof < 0.8) return;
    this.proof = null;
    if (!isBlack(this.canvas)) return;
    if (this.level === 0) return void setTimeout(this.tooSlow);
    this.auto = false;
    this.setLevel(0);
  }

  frame(ms) {
    if (this.auto) this.governor.frame(ms);
  }

  dispose() {
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** Must run in the same task as the drawing: after that the browser may clear the canvas. */
function isBlack(canvas) {
  const c = Object.assign(document.createElement('canvas'), { width: 32, height: 20 }),
    x = c.getContext('2d');
  x.drawImage(canvas, 0, 0, 32, 20);
  return x.getImageData(0, 0, 32, 20).data.every((v, i) => i % 4 === 3 || v < 24);
}

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _w = new THREE.Vector3(),
  _v2 = new THREE.Vector2();
