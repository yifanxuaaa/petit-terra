// Shared shader pieces: the curved horizon, soft contact shading read from the height map, wind,
// and the water.
import * as THREE from 'three';
import { PAD } from './terrain.js';

export const shared = {
  uSeason: { value: 0 }, uTime: { value: 0 }, uFocus: { value: new THREE.Vector2() }, uBend: { value: .0011 },
  uNight: {value:0}, uContact: {value:null}, uOrigin: {value:new THREE.Vector2()},
  uHeights: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uGrid: { value: 0 }, uSnap: { value: 1 }, uOffset: { value: 0 },
  uSun: { value: new THREE.Vector3(.4, .8, .3) }, uSunColor: { value: new THREE.Color('#fff') }, uSky: { value: new THREE.Color('#bfe3f5') },
};
export const TALL = 14, LOW = 3;

export const NOISE = /* glsl */`
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return vnoise(p) * .55 + vnoise(p * 2.03 + 7.) * .3 + vnoise(p * 4.1 + 3.) * .15; }
`;
const BEND = /* glsl */`
vec4 mvPosition = vec4(transformed, 1.);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 bent = modelMatrix * mvPosition;
vW = bent.xyz;
WIND
vec2 away = bent.xz - uFocus;
bent.y -= uBend * dot(away, away);
mvPosition = viewMatrix * bent;
gl_Position = projectionMatrix * mvPosition;
`;
const OCCLUSION = /* glsl */`
float solidAt(vec2 p){ return texture2D(uHeights, p / uSize).r * ${TALL}. - ${LOW}.; }
float openness(vec3 p){
  float shut = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .7854 + .39; vec2 d = vec2(cos(a), sin(a));
    shut += clamp((solidAt(p.xz + d * .55) - p.y - .1) * .75, 0., 1.) * .6 + clamp((solidAt(p.xz + d * 1.5) - p.y - .2) * .4, 0., 1.) * .4;
  }
  return 1. - shut / 8.;
}
`;

/** Give a standard material the shared effects. `ground` adds grass variation and the tile grid. */
export function dress(mat, { ground = false, wind = 0, occlude = true, upright = false } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uBend; uniform vec2 uFocus; varying vec3 vW;')
      .replace('#include <project_vertex>', BEND.replace('WIND', wind ? `float lift = max(0., position.y) * ${wind.toFixed(3)};
        float breeze = uTime*1.6+dot(vW.xz,vec2(.64,.27));
        bent.xz += lift*vec2(sin(breeze)+.32*sin(2.27*breeze),.65*cos(breeze*.82));` : ''));
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D uHeights, uContact; uniform vec2 uSize, uOrigin; uniform float uTime, uGrid, uNight, uSnap, uOffset, uSeason; varying vec3 vW;\n${NOISE}${OCCLUSION}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${ground || upright ? `
        // Only living grass is recolored. Sand, stems, rock and soil keep their hues.
        float turf = smoothstep(.014,.11,diffuseColor.g-diffuseColor.r);
        vec3 meadow = diffuseColor.rgb;
        if(uSeason==1.) meadow *= vec3(.69,.92,1.22);
        if(uSeason==2.) meadow = vec3(.99,.63,.17)*diffuseColor.g;
        if(uSeason==3.) meadow = vec3(.73,.865,.97)*(.54+.59*diffuseColor.g);
        diffuseColor.rgb=mix(diffuseColor.rgb,meadow,turf);` : ''}
        ${ground ? `
        float broad = fbm(vW.xz * .11), fine = vnoise(vW.xz * 2.3), speck = vnoise(vW.xz * 9. + vW.y * 7.);
        vec4 shade=texture2D(uContact,vW.xz/uSize);
        float patchiness = smoothstep(.39,.72,broad+.14*(fine-.5));
        float fleck = smoothstep(.67,.73,fbm(vW.xz*.71)+.14*(speck-.5));
        diffuseColor.rgb *= .8+broad*.23+fine*.08+speck*.067;
        vec3 bright = (uSeason==3.) ? vec3(1.04) : vec3(1.26,1.08,.76);
        diffuseColor.rgb *= mix(vec3(1.),bright,turf*(patchiness*.73+fleck*.55));
        float verge = smoothstep(.06,.76,shade.b+.11*(speck-.5));
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.63,.425,.206),.44*verge*turf);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.9,.72,.38),.62*turf*smoothstep(.08,.74,shade.a+.16*(fine-.5)));
        diffuseColor.rgb *= 1.-.44*shade.r;
        float cloud=vnoise(.039*vW.xz+uTime*vec2(.013,.007));
        diffuseColor.rgb *= 1.-.13*(1.-uNight)*smoothstep(.52,.84,cloud);
        diffuseColor.rgb += vec3(1.7,.68,.1)*uNight*shade.g;
        // Irregular pale seams in exposed earth, continuous across tile boundaries.
        float strata = fract(vW.y + broad*.34 + .06*fine);
        float earth = smoothstep(.045,.2,diffuseColor.r-diffuseColor.g)*step(.01,vW.y);
        float band = smoothstep(.34,.39,strata)-smoothstep(.54,.61,strata);
        diffuseColor.rgb *= 1.+earth*(band*.17+.16*(speck-.52)-.14*smoothstep(.7,.94,strata));
        vec2 cell = abs(fract((vW.xz-uOffset)/uSnap) - .5), area = abs(fract((vW.xz - uOrigin - .5) / 16.) - .5);
        float fw = max(fwidth(vW.x), fwidth(vW.z));
        float line = smoothstep(.5 - .02 - fw, .5 - fw * .3, max(cell.x, cell.y)) * smoothstep(.4, .08, fw);
        float thick = smoothstep(.5 - (.05 + fw) / 16., .5 - fw * .3 / 16., max(area.x, area.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), uGrid * max(line * .28, thick * .6));` : ''}
        ${occlude ? 'float open = openness(vW); diffuseColor.rgb *= mix(vec3(.37, .4, .46), vec3(1.), open);' : ''}`);
    // Grass is lit as the ground it grows from, so its blades do not flicker dark and light.
    if (upright) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);');
  };
  mat.customProgramCacheKey = () => `terra-${ground}-${wind}-${occlude}-${upright}`;
  return mat;
}

const WATER_VERTEX = /* glsl */`
uniform float uTime, uBend; uniform vec2 uFocus; varying vec3 vW, vN, vC; varying vec2 vU;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main(){
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  vC = color; vU = uv; vN = normal;
  ${BEND.replace('WIND', '')}
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.);
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const WATER_HEAD = /* glsl */`
uniform float uTime; uniform vec3 uSun, uSunColor, uSky; uniform vec2 uSize; uniform sampler2D uEdge, uSand, uShore;
uniform bool uReflect;
varying vec3 vW, vN, vC; varying vec2 vU;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
vec3 ripple(vec2 p, float k){
  float e = .12; vec2 a = p * 1.1 + uTime * vec2(.22, .13), b = p * 2.3 - uTime * vec2(.17, .25);
  float h = vnoise(a) + .5 * vnoise(b), x = vnoise(a + vec2(e, 0)) + .5 * vnoise(b + vec2(e, 0)), z = vnoise(a + vec2(0, e)) + .5 * vnoise(b + vec2(0, e));
  return normalize(vec3((h - x) * k, 1., (h - z) * k));
}
vec3 litWater(vec3 base, vec3 n, float shade, float gloss){
  vec3 eye = normalize(cameraPosition - vW), half_ = normalize(eye + uSun);
  float rim = pow(1. - max(dot(n, eye), 0.), 4.);
  vec3 c = base * (uSky * .45 + uSunColor * (.28 + .42 * shade));
  c = mix(c, uSky * 1.05, rim * .55);
  return c + uSunColor * pow(max(dot(n, half_), 0.), 180.) * gloss * shade;
}
`;
const TAIL = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const BODY = {
  pool: /* glsl */`void main(){
  float edge = texture2D(uEdge, vW.xz / uSize).r, t = uTime;
  vec3 n = ripple(vW.xz, .5);
  vec3 c = mix(vec3(.39,.9,.78),vec3(.018,.38,.66),smoothstep(.04,.86,edge));
  float caustic = abs(fbm(vW.xz*2.2+n.xz*2.+t*.12)-fbm(vW.zx*2.1-t*.15));
  c += vec3(.19,.23,.16)*(1.-smoothstep(.01,.06,caustic))*(1.-edge);
  c *= .91+.17*fbm(vW.xz*.8+t*.08);
  vec2 w = vW.xz + n.xz * .5; float web = abs(vnoise(w * 1.5 + t * .16) - vnoise(w * 1.7 - t * .13 + 9.)); float glint = smoothstep(.07, .0, web) * .16;
  float wob = edge + (vnoise(vW.xz * 3. + t * .5) - .5) * .12;
  float foam = smoothstep(.17, .1, wob) * .75 + smoothstep(.03, 0., abs(wob - .3 - .03 * sin(t * 1.2))) * .3;
  c = litWater(c + glint, n, getShadowMask(), .8);
  vec4 impact=texture2D(uShore,vW.xz/uSize);
  float wake=impact.a<.001 ? impact.b : 0.;
  foam+=wake*(.28+.54*pow(.5+.5*cos(21.*wake+t*4.8+2.*n.x),5.));
  if(uReflect) {
    vec3 eye=isOrthographic ? vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])
                             : normalize(cameraPosition-vW);
    vec3 ray=reflect(-eye,n);
    for(int j=1;j<=9;j++) {
      vec3 q=vW+ray*(float(j)*.68);
      vec4 hit=texture2D(uShore,q.xz/uSize);
      if(hit.a*17.-1.>q.y) {
        c=mix(c,hit.rgb*(uSky*.5+uSunColor*.47),.52-.026*float(j));
        break;
      }
    }
  }
  c = mix(c, uSunColor * .72 + uSky * .3, clamp(foam, 0., 1.));
  gl_FragColor = vec4(c, mix(.72, .93, smoothstep(0., .8, edge)) + foam * .1);`,
  fall: /* glsl */`void main(){
  float t = uTime, d = vU.y;
  d = sqrt(.06+d)*1.65;
  float streak = vnoise(vec2(vU.x * 7., d * .9 - t * 2.6)) * .6 + vnoise(vec2(vU.x * 17., d * 1.6 - t * 3.9)) * .4;
  vec3 c = mix(vec3(.2, .6, .78), vec3(.92, .98, 1.), smoothstep(.32, .72, streak + vC.y * .5 + (1. - vC.x) * .1));
  c *= uSky * .45 + uSunColor * (.4 + .4 * getShadowMask());
  float froth = smoothstep(.58,.94,vC.y + .35*vnoise(vW.xz*5.+t*2.));
  c += froth*(uSky+uSunColor)*.32;
  gl_FragColor = vec4(c, .86 + streak * .14);`,
  sea: /* glsl */`void main(){
  vec2 q = (vW.xz + ${PAD}.) / (uSize + 2. * ${PAD}.); float t = uTime;
  bool on = all(greaterThan(q, vec2(0.))) && all(lessThan(q, vec2(1.)));
  float floor_ = on ? texture2D(uSand, q).r * 2.4 - 2.4 : -2.4;
  float deep = clamp((-.55 - floor_) / 1.7, 0., 1.);
  vec3 n = ripple(vW.xz * .55, .55);
  vec3 c = mix(vec3(.36, .9, .86), vec3(.03, .47, .77), smoothstep(0., .9, deep));
  c *= .94 + .12 * fbm(vW.xz * .05 + t * .01);
  float surf = .5+.5*sin(deep*33.+t*1.4+fbm(vW.xz*.43)*5.);
  c += vec3(.15,.24,.19)*pow(surf,4.)*(1.-smoothstep(.06,.45,deep));
  float wave = deep * 9. + t * .55 + vnoise(vW.xz * .35) * 2.2;
  float foam = smoothstep(.09, .03, deep + (vnoise(vW.xz * 1.8 + t * .3) - .5) * .06) * .85 + smoothstep(.9, 1., sin(wave)) * smoothstep(.42, .05, deep) * .55 * vnoise(vW.xz * 2.2);
  c = litWater(c, n, getShadowMask(), .7);
  c = mix(c, uSunColor * .72 + uSky * .3, clamp(foam, 0., 1.));
  gl_FragColor = vec4(c, clamp(mix(.45, 1., smoothstep(0., .75, deep)) + foam * .4, 0., 1.));`,
};

export function waterMaterial(kind, textures) {
  const m = new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX, fragmentShader: WATER_HEAD + BODY[kind] + TAIL, vertexColors: true, lights: true, fog: true, transparent: true,
    depthWrite: kind !== 'fall', side: kind === 'fall' ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]),
  });
  Object.assign(m.uniforms, shared, textures);
  return m;
}

/** Red-channel texture over the map, `k` samples a tile. */
export function field(w, h, k, value) {
  const data = new Uint8Array(w * k * h * k);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) data[y * w * k + x] = Math.max(0, Math.min(255, Math.round(value((x + .5) / k, (y + .5) / k) * 255)));
  const t = new THREE.DataTexture(data, w * k, h * k, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
