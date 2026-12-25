// All materials. Lighting is baked or comes from light probes, so nothing here needs
// real-time shadows or many lights. That is what keeps weak GPUs fast.

import * as THREE from 'three';

// colours are handled by hand in the shaders below, so three.js must not convert them
THREE.ColorManagement.enabled = false;

// uniforms shared by every material
export const G = {
  uFogC: { value: new THREE.Color(0xcfe6ee) }, uFogR: { value: new THREE.Vector2(45, 210) },
  uSee: { value: 999 }, uSeeC: { value: new THREE.Color(0x05040a) },
  uExp: { value: 1.0 }, uSat: { value: 1.12 }, uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
};

const COMMON = /* glsl */`
uniform vec3 uFogC; uniform vec2 uFogR; uniform float uSee; uniform vec3 uSeeC; uniform float uExp; uniform float uSat;
vec3 toLin(vec3 c){ return c * c; }
vec3 finish(vec3 c, float d){
  c = mix(c, toLin(uFogC), clamp((d - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0) * 0.85);
  c = mix(c, uSeeC, smoothstep(uSee * 0.55, uSee, d));
  c *= uExp;
  c = c * (1.0 + c * 0.16) / (1.0 + c * 0.82);
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = max(vec3(0.0), mix(vec3(l), c, uSat));
  return sqrt(c);
}`;

const shared = () => ({ uFogC: G.uFogC, uFogR: G.uFogR, uSee: G.uSee, uSeeC: G.uSeeC, uExp: G.uExp, uSat: G.uSat, uTime: G.uTime });

/** Static map: texture array x tint x baked light. */
export function worldMaterial(texArray, light, range) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared(), uTex: { value: texArray }, uLm: { value: light }, uRange: { value: range } },
    vertexShader: /* glsl */`
      attribute vec2 uvw; attribute vec2 uvl; attribute vec4 tint; attribute vec4 aux;
      varying vec2 vUv; varying vec2 vLm; varying vec3 vTint; varying float vGlow; varying float vD; flat varying float vLayer;
      void main(){ vUv = uvw; vLm = uvl; vTint = tint.rgb * tint.rgb; vGlow = tint.a; vLayer = aux.x;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      precision highp sampler2DArray;
      uniform sampler2DArray uTex; uniform sampler2D uLm; uniform float uRange;
      varying vec2 vUv; varying vec2 vLm; varying vec3 vTint; varying float vGlow; varying float vD; flat varying float vLayer;
      ${COMMON}
      void main(){
        vec3 lm = texture2D(uLm, vLm).rgb; lm = lm * lm * uRange;
        vec3 t = texture(uTex, vec3(vUv, floor(vLayer + 0.5))).rgb;
        vec3 a = vTint * t * t * 1.28;
        vec3 c = a * lm + a * vGlow * 2.6;
        gl_FragColor = vec4(finish(c, vD), 1.0);
      }`,
  });
}

/** Characters, guns, props: vertex colours lit by a probe plus the sun. */
export function litMaterial(o = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...shared(), uSunDir: G.uSunDir,
      uUp: { value: new THREE.Color(0.7, 0.75, 0.8) }, uMid: { value: new THREE.Color(0.55, 0.55, 0.55) }, uDn: { value: new THREE.Color(0.4, 0.36, 0.3) }, uSun: { value: new THREE.Color(1.6, 1.45, 1.2) },
      uRim: { value: new THREE.Color(0, 0, 0) }, uRimP: { value: 2.6 }, uAdd: { value: new THREE.Color(0, 0, 0) }, uAlpha: { value: 1 }, uSpec: { value: o.spec === undefined ? 0.25 : o.spec }, uWind: { value: o.wind || 0 },
    },
    vertexShader: /* glsl */`
      attribute vec4 vcol; varying vec4 vC; varying vec3 vN; varying vec3 vV; varying float vD; uniform float uTime; uniform float uWind;
      #include <common>
      #include <skinning_pars_vertex>
      void main(){
        vC = vec4(vcol.rgb * vcol.rgb, vcol.a);
        vec3 objectNormal = normal; vec3 transformed = position;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0); vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vec4 wp = modelMatrix * vec4(transformed, 1.0); vN = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        if (uWind > 0.0) wp.xyz += vec3(sin(uTime * 1.6 + wp.x * 1.3 + wp.y), 0.0, cos(uTime * 1.3 + wp.z * 1.1)) * uWind * max(0.0, position.y);
        vV = cameraPosition - wp.xyz; vec4 mv = viewMatrix * wp; vD = -mv.z; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uUp; uniform vec3 uMid; uniform vec3 uDn; uniform vec3 uSun; uniform vec3 uSunDir; uniform vec3 uRim; uniform float uRimP; uniform vec3 uAdd; uniform float uAlpha; uniform float uSpec;
      varying vec4 vC; varying vec3 vN; varying vec3 vV; varying float vD;
      ${COMMON}
      void main(){
        vec3 n = normalize(vN); vec3 v = normalize(vV);
        vec3 amb = n.y > 0.0 ? mix(uMid, uUp, n.y) : mix(uMid, uDn, -n.y);
        float nl = max(0.0, dot(n, uSunDir));
        vec3 c = vC.rgb * 0.92 * (amb + uSun * nl);
        float sp = pow(max(0.0, dot(n, normalize(v + uSunDir))), 24.0);
        c += uSpec * (sp * uSun * 0.5 + amb * pow(1.0 - max(0.0, dot(n, v)), 4.0) * 0.6);
        c += vC.rgb * vC.a * 3.0;
        c += uRim * pow(1.0 - max(0.0, dot(n, v)), uRimP) + uAdd;
        gl_FragColor = vec4(finish(c, vD), uAlpha);
      }`,
    side: o.side || THREE.FrontSide, transparent: !!o.transparent,
  });
  return m;
}

/** Flat silhouette shown through walls for revealed enemies. */
export function ghostMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 0.75 } },
    vertexShader: `#include <common>\n#include <skinning_pars_vertex>\nvarying vec3 vN; varying vec3 vV; void main(){ vec3 objectNormal = normal; vec3 transformed = position;\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>\nvec4 wp = modelMatrix * vec4(transformed, 1.0); vN = normalize(mat3(modelMatrix) * objectNormal); vV = cameraPosition - wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vV; void main(){ float r = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.4); gl_FragColor = vec4(uC, uA * (0.25 + r)); }`,
    transparent: true, depthTest: false, depthWrite: false,
  });
}

export function skyMaterial(top, hor, sunDir, sunCol, night) {
  return new THREE.ShaderMaterial({
    uniforms: { uTop: { value: new THREE.Color(...top) }, uHor: { value: new THREE.Color(...hor) }, uSunDir: G.uSunDir, uSunC: { value: new THREE.Color(...sunCol) }, uNight: { value: night ? 1 : 0 }, uTime: G.uTime, uSee: G.uSee },
    vertexShader: `varying vec3 vP; void main(){ vP = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunDir; uniform vec3 uSunC; uniform float uNight; uniform float uTime; uniform float uSee; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec3 d = normalize(vP); float y = max(0.0, d.y);
        vec3 c = mix(uHor, uTop, pow(y, 0.55));
        float s = max(0.0, dot(d, uSunDir));
        c += uSunC * (pow(s, 900.0) * 4.0 + pow(s, 24.0) * 0.18 + pow(s, 5.0) * 0.08) * (1.0 - uNight * 0.6);
        if (d.y > 0.01) {
          vec2 q = d.xz / (d.y + 0.22) * 1.3 + uTime * 0.004;
          float f = n2(q * 1.6) * 0.55 + n2(q * 3.7) * 0.3 + n2(q * 8.0) * 0.15;
          float k = smoothstep(0.52, 0.66, f) * smoothstep(0.02, 0.25, d.y);
          c = mix(c, mix(uHor * 1.05 + uSunC * 0.12, vec3(1.0), 0.35 * (1.0 - uNight)), k * (0.62 - uNight * 0.42));
          if (uNight > 0.5) c += step(0.9965, h(floor(d.xz / (d.y + 0.2) * 140.0))) * 0.7 * y;
        }
        c = mix(c, vec3(0.02, 0.015, 0.035), step(uSee, 100.0));
        gl_FragColor = vec4(sqrt(clamp(c * 0.92, 0.0, 1.0)), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
}

/** Animated smoke ball. Opaque from outside, soft at the rim. */
export function smokeMaterial(a, b) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared(), uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uK: { value: 0 }, uSeed: { value: Math.random() * 50 } },
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD; uniform float uTime; uniform float uSeed;
      void main(){ vec3 p = position; float w = sin(p.x*5.0+uTime*0.9+uSeed)*sin(p.y*6.0-uTime*0.7)*sin(p.z*5.5+uTime*0.8); p *= 1.0 + w*0.035; vP = position; vec4 wp = modelMatrix * vec4(p,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = cameraPosition - wp.xyz; vec4 mv = viewMatrix*wp; vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uA; uniform vec3 uB; uniform float uK; uniform float uTime; uniform float uSeed; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
      ${COMMON}
      float h(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.5, 71.7))) * 43758.5); }
      float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 q = vP*3.2 + vec3(uTime*0.12, -uTime*0.18, uSeed); float f = n3(q)*0.65 + n3(q*2.3)*0.35; float up = normalize(vN).y*0.5+0.5;
        vec3 c = mix(uB, uA, clamp(f*0.75 + up*0.45, 0.0, 1.0)); float e = abs(dot(normalize(vN), normalize(vV)));
        float a = uK * smoothstep(0.0, 0.32, e + f*0.18); gl_FragColor = vec4(finish(toLin(c)*1.15, vD), min(1.0, a*1.02)); }`,
    transparent: true, side: THREE.DoubleSide,
  });
}
export { COMMON, shared };
