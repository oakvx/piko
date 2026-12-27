import * as THREE from 'three';
/* ------------------------------------------------------------------------------------------
   Piko's jelly. The body also exists as a small distance volume, so light can really travel
   through it: the shader walks the refracted ray inside the volume, measures the thickness,
   absorbs colour along the way, gathers the lamp light woken up inside, and finds the face,
   which is suspended a few millimetres under the surface.
------------------------------------------------------------------------------------------ */
// Highlights must stay inside half-float range, or bloom turns the whole frame black.
THREE.ShaderChunk.opaque_fragment = 'outgoingLight = min( outgoingLight, vec3( 48.0 ) );\n' + THREE.ShaderChunk.opaque_fragment;

export const BODY = { RW: 0.645, H: 1.26, YW: 0.44, DEPTH: 0.9, EYE: 0.735 };
export const BOX = { min: new THREE.Vector3(-0.84, -0.14, -0.72), size: new THREE.Vector3(1.68, 1.52, 1.44) };
const RANGE = 0.36,
  IOR = 1.36;

/** Same shape as brand/mascot/sculpt.py, sampled on a coarse grid (test/jelly.test.js keeps the two in step). */
export function bodyVolume(nx = 46, ny = 46, nz = 42) {
  const { RW, H, YW, DEPTH } = BODY,
    f = new Float32Array(nx * ny * nz),
    at = (i, j, k) => i + nx * (j + ny * k),
    dx = BOX.size.x / (nx - 1),
    dy = BOX.size.y / (ny - 1),
    dz = BOX.size.z / (nz - 1);
  const X = (i) => BOX.min.x + i * dx,
    Y = (j) => BOX.min.y + j * dy,
    Z = (k) => BOX.min.z + k * dz;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const y = Y(j),
          rho = Math.hypot(X(i), Z(k) / DEPTH) / RW;
        f[at(i, j, k)] = y >= YW ? rho ** 2.35 + ((y - YW) / (H - YW)) ** 2.55 - 1 : rho ** 3 + ((YW - y) / YW) ** 3.4 - 1;
      }
  const smin = (a, b, k) => {
    const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
    return b * (1 - h) + a * h - k * h * (1 - h);
  };
  const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => (Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz) - 1) * Math.min(rx, ry, rz);
  const out = new Uint16Array(f.length),
    c = (v, n) => Math.min(n - 1, Math.max(0, v));
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const gx = (f[at(c(i + 1, nx), j, k)] - f[at(c(i - 1, nx), j, k)]) / (2 * dx),
          gy = (f[at(i, c(j + 1, ny), k)] - f[at(i, c(j - 1, ny), k)]) / (2 * dy),
          gz = (f[at(i, j, c(k + 1, nz))] - f[at(i, j, c(k - 1, nz))]) / (2 * dz);
        const x = X(i),
          y = Y(j),
          z = Z(k);
        let d = f[at(i, j, k)] / Math.max(0.9, Math.hypot(gx, gy, gz));
        for (const s of [-1, 1]) {
          d = smin(d, ell(x, y, z, s * 0.245, 0.03, 0.115, 0.18, 0.1, 0.245), 0.09);
          d = smin(d, ell(x, y, z, s * 0.622, 0.53, 0, 0.1, 0.115, 0.115), 0.11);
        }
        out[at(i, j, k)] = THREE.DataUtils.toHalfFloat(Math.max(-RANGE, Math.min(RANGE, d)));
      }
  const t = new THREE.Data3DTexture(out, nx, ny, nz);
  t.format = THREE.RedFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** GLSL shared by the jelly, the table and the caustics pass. */
export const VOLUME = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uVol; uniform vec3 uBoxMin, uBoxSize; uniform mat4 uToBody; uniform vec4 uJiggle; // shear x, shear z, squash
  uniform vec3 uLampPos, uLampDir, uLampCol; uniform vec2 uLampCone; uniform vec3 uAbsorb, uScatter; uniform float uFloor, uDense;
  float lean(float y){ return pow(clamp(y/1.3,1e-4,1.2),1.5); }
  vec3 relax_(vec3 p){ float y=p.y/uJiggle.z, h=lean(y), w=sqrt(uJiggle.z); return vec3(p.x*w-uJiggle.x*h, y, p.z*w-uJiggle.y*h); }
  vec3 wobble(vec3 p){ float h=lean(p.y), w=sqrt(uJiggle.z); return vec3((p.x+uJiggle.x*h)/w, p.y*uJiggle.z, (p.z+uJiggle.y*h)/w); }
  float vol(vec3 p){ p=relax_(p); vec3 u=(p-uBoxMin)/uBoxSize, o=max(abs(u-.5)-.5,0.)*uBoxSize; return texture(uVol,clamp(u,0.,1.)).r+length(o); }
  vec3 volN(vec3 p){ const vec2 e=vec2(.018,-.018); return normalize(e.xyy*vol(p+e.xyy)+e.yyx*vol(p+e.yyx)+e.yxy*vol(p+e.yxy)+e.xxx*vol(p+e.xxx)); }
  float inside(vec3 p, vec3 d, int n){ float t=.02; for(int i=0;i<16;i++){ if(i>=n) break; float h=-vol(p+d*t); if(h<.003) break; t+=max(h*.95,.012); } return t; }
  vec2 hitBox(vec3 o, vec3 d){ d+=vec3(lessThan(abs(d),vec3(1e-5)))*1e-5; vec3 a=(uBoxMin-o)/d,b=(uBoxMin+uBoxSize-o)/d,l=min(a,b),h=max(a,b); return vec2(max(max(l.x,l.y),l.z),min(min(h.x,h.y),h.z)); }
  vec3 lampAt(vec3 w){ vec3 l=w-uLampPos; float d=length(l); float c=smoothstep(uLampCone.y,uLampCone.x,dot(l/d,uLampDir)); return uLampCol*c/(d*d); }`;

const FACE = /* glsl */ `
  uniform vec3 uEye; uniform vec2 uLook; uniform float uOpen, uSmile, uMouth, uFrown, uWide, uGlow;
  float rbox(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
  float arc(vec2 p, float r, float w){ p.y+=r*.55; float a=atan(p.x,p.y+1e-6), c=clamp(a,-1.05,1.05); return length(p-r*vec2(sin(c),cos(c)))-w; }
  // uSmile: 1 = happy arcs, -1 = asleep, 0 = open pills
  float eyeD(vec2 p){ vec2 b=vec2(.053,.080*uWide*max(uOpen,.10)); float d=rbox(p,b,min(.053,b.y)); return mix(d,arc(p*vec2(1.,uSmile<0.?-1.:1.),.070,.0205),abs(uSmile)); }
  vec2 faceQ(vec2 p){ return p-uLook; }
  float eyesD(vec2 p){ p=faceQ(p); return min(eyeD(p-vec2(-.160,0.)),eyeD(p-vec2(.160,0.))); }
  float mouthD(vec2 p){ p=faceQ(p)-vec2(0.,-.115); float s=mix(arc(vec2(p.x,-p.y)-vec2(0.,-.020),.052,.0135),arc(p-vec2(0.,-.006),.046,.0135),uFrown), o=length(p*vec2(1.,.92))-.034; return mix(s,o,uMouth); }
  float faceD(vec2 p){ return min(eyesD(p),mouthD(p)); }
  /** first crossing of the curved sheet that carries the face: t, x, y, side */
  vec4 sheet(vec3 o, vec3 d, float len){ const vec2 ab=vec2(1./.585,1./.500); vec3 a=relax_(o), e=(relax_(o+d*.4)-a)/.4; vec2 p=a.xz*ab,q=e.xz*ab; float A=dot(q,q),B=dot(p,q),C=dot(p,p)-1.,D=B*B-A*C;
    if(D<=0.) return vec4(-1.); float s=sqrt(D), t0=(-B-s)/A, t1=(-B+s)/A; vec3 h0=a+e*t0, h1=a+e*t1;
    if(t0>0.&&t0<len&&h0.z>.12&&faceD(vec2(h0.x,h0.y-${BODY.EYE}))<.02) return vec4(t0,h0.x,h0.y-${BODY.EYE},1.);
    if(t1>0.&&t1<len&&h1.z>.12) return vec4(t1,h1.x,h1.y-${BODY.EYE},t0>0.?-1.:-1.); return vec4(-1.); }`;

export function jellyUniforms(volume) {
  return {
    uVol: { value: volume },
    uBoxMin: { value: BOX.min },
    uBoxSize: { value: BOX.size },
    uToBody: { value: new THREE.Matrix4() },
    uJiggle: { value: new THREE.Vector4(0, 0, 1, 0) },
    uLampPos: { value: new THREE.Vector3() },
    uLampDir: { value: new THREE.Vector3(0, -1, 0) },
    uLampCol: { value: new THREE.Color() },
    uLampCone: { value: new THREE.Vector2() },
    uAbsorb: { value: new THREE.Vector3() },
    uScatter: { value: new THREE.Vector3() },
    uAmbient: { value: new THREE.Color() },
    uFloor: { value: 0 },
    uClear: { value: 1 },
    uFocus: { value: 2.6 },
    uCloud: { value: 0.3 },
    uSignal: { value: 0 },
    uDense: { value: 2.2 },
    uEye: { value: new THREE.Color('#120805') },
    uLook: { value: new THREE.Vector2() },
    uOpen: { value: 1 },
    uSmile: { value: 0 },
    uMouth: { value: 0 },
    uFrown: { value: 0 },
    uWide: { value: 1 },
    uGlow: { value: 0 },
    uNode: { value: new THREE.Matrix4() },
    uNodeInv: { value: new THREE.Matrix4() },
  };
}

/** Physical material whose transmission is replaced by a walk through the body volume. */
export function jellyMaterial(u, { body = true, roughness = 0.16, steps = 14, samples = 6 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#fff',
    roughness,
    transmission: 1,
    ior: IOR,
    thickness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    if (body)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VOLUME}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = wobbleLocal(position);')
        .replace(
          'void main() {',
          `uniform mat4 uNode; uniform mat4 uNodeInv; vec3 wobbleLocal(vec3 p){ return (uNodeInv*vec4(wobble((uNode*vec4(p,1.)).xyz),1.)).xyz; }\nvoid main() {`,
        );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${VOLUME}\nuniform vec3 uAmbient; uniform float uClear,uFocus,uCloud,uSignal;\n${FACE}`,
      )
      .replace(
        '#include <transmission_fragment>',
        /* glsl */ `
      material.transmissionAlpha=1.; // this chunk replaces the one that sets it
      { vec3 P=vWorldPosition, Vw=normalize(cameraPosition-P), Nw=transformNormalByInverseViewMatrix(normal,viewMatrix);
        vec3 R=refract(-Vw,Nw,1./${IOR}); mat3 B=mat3(uToBody); vec3 lp=(uToBody*vec4(P,1.)).xyz, lamp=(uToBody*vec4(uLampPos,1.)).xyz, rd=normalize(B*R);
        ${
          body
            ? `lp-=normalize(B*Nw)*.012; float len=inside(lp,rd,${steps}); vec3 q=lp+rd*len, nq=volN(q); float cq=dot(rd,nq), kq=1.-${(IOR * IOR).toFixed(4)}*(1.-cq*cq), tir=1.-smoothstep(-.02,.42,kq); vec3 od=normalize(mix(${IOR}*rd+(sqrt(max(kq,0.))-${IOR}*cq)*nq,reflect(rd,-nq),tir)); float thick=len;`
            : `float len=.11, thick=.30, tir=0.; vec3 q=lp+rd*len, od=normalize(mix(B*-Vw,rd,1.9));`
        }
        vec3 qw=P+R*len, ow=normalize(transpose(B)*od); float blur=uCloud+.10*len;
        // behind the jelly: rays that leave downwards land on the table, the others look into the room
        float down=1.-smoothstep(-.22,.10,ow.y), tt=max(min((uFloor-qw.y)/min(ow.y,-.02),7.),.02);
        vec4 nd=projectionMatrix*viewMatrix*vec4(qw+ow*tt,1.); vec2 sa=nd.xy/nd.w*.5+.5; nd=projectionMatrix*viewMatrix*vec4(qw+ow*2.4,1.); vec2 sb=nd.xy/nd.w*.5+.5;
        vec3 back=mix(getTransmissionSample(clamp(sb,.004,.996),blur,${IOR}).rgb,getTransmissionSample(clamp(sa,.004,.996),blur,${IOR}).rgb,down);
        // the lamp itself, seen through the lens the body makes
        float seen=max(dot(ow,normalize(uLampPos-qw)),0.); back+=uLampCol*(pow(seen,60.)*.010+pow(seen,9.)*.0012); back*=mix(1.,.45,tir);
        ${
          body
            ? /* glsl */ `
        // the face, suspended under the surface
        vec4 fs=sheet(lp,rd,len); float cover=0.;
        if(fs.x>0.){ vec2 fp=fs.yz; float d=faceD(fp), aa=length(fwidth(P))*.55+.0004; cover=1.-smoothstep(-aa,aa,d);
          if(cover>0.){ vec2 e=vec2(.004,0.), g=normalize(vec2(faceD(fp+e.xy)-faceD(fp-e.xy),faceD(fp+e.yx)-faceD(fp-e.yx))+1e-5); float k=clamp(-d/.030,0.,1.);
            vec3 N=normalize(vec3(fs.y/.342,0.,sqrt(max(1.-fs.y*fs.y/.342,.02))/.5)), n=normalize(vec3(N.z,0.,-N.x)*g.x*(1.-k)+vec3(0.,1.,0.)*g.y*(1.-k)+N*(k*.9+.18))*fs.w;
            vec3 xw=P+R*fs.x, L=normalize(B*(uLampPos-xw)), Hh=normalize(L-rd); vec3 li=lampAt(xw);
            vec3 ec=uEye*(li*max(dot(n,L),0.)*.12+uAmbient*.6)+li*pow(max(dot(n,Hh),0.),120.)*.10;
            vec2 cp=faceQ(fp); cp.x=abs(cp.x)-.160; vec2 cc=faceQ(fp); cc.x-=sign(cc.x)*.160; float cat=(1.-smoothstep(.0125,.0155,length(cc-vec2(-.017,.036*uWide))))*smoothstep(.75,1.,uOpen)*(1.-min(abs(uSmile)*3.,1.))*step(0.,fs.w);
            ec+=cat*(vec3(.30)+li*.05); ec+=uEye*uGlow;
            back=mix(back,ec,cover); thick=mix(thick,fs.x,cover); len=mix(len,fs.x,cover); } }`
            : ''
        }
        vec3 col=back*exp(-uAbsorb*thick)*mix(uClear,1.,${body ? 'cover' : '0.'});
        // lamp light woken up inside: single scattering, brighter on the far side where the body focuses it
        vec3 sum=vec3(0.); float j0=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), e=1.-exp(-uDense*len);
        for(int i=0;i<${samples};i++){ float t=-log(1.-(float(i)+j0)/float(${samples})*e*.999)/uDense; vec3 x=lp+rd*t, ld=normalize(lamp-x);
          ${body ? 'float dl=inside(x,ld,8), k=smoothstep(.12,1.30,dl), foc=mix(.16,uFocus,k*k);' : 'float dl=.12, foc=1.1;'}
          sum+=lampAt(P+R*t)*exp(-uAbsorb*(dl+t))*foc*(.75-.5*dot(rd,ld)); }
        col+=uScatter*sum*(e/uDense)/float(${samples});
        col+=uAmbient*(1.-exp(-uScatter*len*9.))*exp(-uAbsorb*len*.35);
        ${body ? '' : 'col+=uScatter*uSignal*(.6+.4*max(dot(Nw,Vw),0.));'}
        totalDiffuse=clamp(col,vec3(0.),vec3(64.)); if(!(col.r+col.g+col.b<1e6)) totalDiffuse=vec3(0.); }`,
      );
  };
  m.customProgramCacheKey = () => `jelly${body}${steps}${samples}`;
  return m;
}

/* ---- light that goes through Piko and lands on the table ---------------------------------- */
export class Caustics {
  constructor(u, { size = 512, grid = 150, span = 5.2, ior = 1.22 } = {}) {
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.shared = u;
    this.center = new THREE.Vector2();
    this.u = {
      ...u,
      uCenter: { value: this.center },
      uSpan: { value: span },
      uFrom: { value: new THREE.Matrix4() },
      uAim: { value: new THREE.Vector3() },
      uIor: { value: ior },
    };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2, grid, grid),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: this.u,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        vertexShader: /* glsl */ `${VOLUME} uniform vec2 uCenter; uniform float uSpan,uIor; uniform mat4 uFrom; uniform vec3 uAim; out vec2 vOld,vNew; out float vHit,vLen;
        void main(){ mat3 B=mat3(uToBody),I=mat3(uFrom); vec3 w=normalize(uAim-uLampPos), x=normalize(cross(vec3(0.,1.,.001),w)), y=cross(w,x), d=normalize(uAim+(x*position.x+y*position.y)*.98-uLampPos);
          vec3 lo=(uToBody*vec4(uLampPos,1.)).xyz, ld=normalize(B*d); vec2 h=hitBox(lo,ld); float t=max(h.x,0.), k=1.; vHit=0.; vLen=0.;
          vOld=vNew=(uLampPos+d*((uFloor-uLampPos.y)/d.y)).xz;
          if(h.x<h.y){ for(int i=0;i<26;i++){ k=vol(lo+ld*t); if(k<.004||t>h.y) break; t+=max(k*.92,.006); }
            if(k<.02&&t<h.y){ vec3 p=lo+ld*t, n=volN(p); float ci=clamp(dot(-ld,n),0.,1.); vec3 r=refract(ld,n,1./uIor); float L=inside(p-n*.01,r,16); vec3 q=p+r*L, m=volN(q), o=refract(r,-m,uIor);
              if(dot(o,o)>.01){ vec3 qw=(uFrom*vec4(q,1.)).xyz, ow=normalize(I*o); if(ow.y<-.02){ vNew=(qw+ow*((uFloor-qw.y)/ow.y)).xz; vLen=L; vHit=1.-pow(clamp(1.-ci,0.,1.),5.); } else if(qw.y<.12){ vNew=qw.xz; vLen=L; vHit=.6; } } } }
          gl_Position=vec4((vNew-uCenter)/uSpan*2.,0.,1.); }`,
        fragmentShader: /* glsl */ `precision highp float; uniform vec3 uAbsorb; in vec2 vOld,vNew; in float vHit,vLen; out vec4 c;
        void main(){ if(vHit<.35) discard; vec2 a=dFdx(vOld),b=dFdy(vOld),e=dFdx(vNew),f=dFdy(vNew); float o=abs(a.x*b.y-a.y*b.x), n=abs(e.x*f.y-e.y*f.x), k=min(o/max(n,1e-7),7.); c=vec4(exp(-uAbsorb*vLen*.62)*k*vHit,1.); }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
    this.cam = new THREE.Camera();
    this._c = new THREE.Color();
  }
  render(r) {
    this.u.uFrom.value.copy(this.u.uToBody.value).invert();
    this.u.uAim.value.set(0, 0.62, 0).applyMatrix4(this.u.uFrom.value);
    this.center.set(this.u.uAim.value.x, this.u.uAim.value.z);
    const old = r.getRenderTarget(),
      a = r.getClearAlpha();
    r.getClearColor(this._c);
    r.setRenderTarget(this.rt);
    r.setClearColor(0, 0);
    r.clear();
    r.render(this.scene, this.cam);
    r.setRenderTarget(old);
    r.setClearColor(this._c, a);
  }
  /** Teach a lit material to receive the coloured light and the tinted shadow of the jelly (first spot light only). */
  receive(mat) {
    if (mat.userData.jelly) return;
    mat.userData.jelly = true;
    const u = this.shared,
      own = this.u,
      prev = mat.onBeforeCompile,
      tex = this.rt.texture;
    mat.onBeforeCompile = (s, r) => {
      prev?.call(mat, s, r);
      Object.assign(s.uniforms, u, { uCaus: { value: tex }, uCenter: own.uCenter, uSpan: own.uSpan });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW_;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvW_=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>\n${VOLUME}\nvarying vec3 vW_; uniform sampler2D uCaus; uniform vec2 uCenter; uniform float uSpan;
        float jellyShade(vec3 w){ vec3 o=(uToBody*vec4(w,1.)).xyz, l=(uToBody*vec4(uLampPos,1.)).xyz, d=normalize(l-o); vec2 h=hitBox(o-d*.001,d); if(h.x>h.y||h.y<0.) return 1.; float t=max(h.x,.03),k=1.; for(int i=0;i<18;i++){ float v=vol(o+d*t); k=min(k,.5+.5*v/(.035*t+.012)); if(k<0.||t>h.y) break; t+=clamp(abs(v),.02,.2); } k=clamp(k,0.,1.); return k*k*(3.-2.*k); }`,
        )
        .replace(
          '#include <lights_fragment_begin>',
          THREE.ShaderChunk.lights_fragment_begin.replace(
            'getSpotLightInfo( spotLight, geometryPosition, directLight );',
            /* glsl */ `getSpotLightInfo( spotLight, geometryPosition, directLight );
          if ( UNROLLED_LOOP_INDEX == 0 ) { float js=jellyShade(vW_); vec2 cu=(vW_.xz-uCenter)/uSpan+.5; vec3 cc=vec3(0.); if(vW_.y<.35&&all(greaterThan(cu,vec2(0.)))&&all(lessThan(cu,vec2(1.)))) cc=min(texture2D(uCaus,cu).rgb*.75+textureLod(uCaus,cu,2.5).rgb*.35,vec3(40.)); directLight.color*=js+cc+(1.-js)*exp(-uAbsorb*.9-uDense*.75)*.55; }`,
          ),
        );
    };
    mat.customProgramCacheKey = () => 'jelly-table' + mat.type;
    mat.needsUpdate = true;
  }
}
