// Sun, sky, clouds and haze, all driven by the time of day.
import * as THREE from 'three';
import { NOISE, shared } from './materials.js';

const KEYS = [ // hour, sun, sun strength, top of sky, horizon, ground light
  [0, '#a6bcff', .45, '#101d47', '#46587f', '#343956'], [5, '#c5b5ef', .6, '#443d83', '#ce8e9a', '#554563'],
  [6, '#ffb27a', 1.7, '#6f93c9', '#ffd3ae', '#8a7566'], [8, '#ffe1b3', 2.72, '#4f9ce2', '#d3e9f2', '#a8a07c'],
  [12, '#fff0d5', 3.12, '#3c93e6', '#b5dff6', '#b3ab84'], [16.5, '#ffe6bd', 3, '#4a98de', '#d6e6ec', '#aba07a'],
  [18.5, '#ff9f5e', 2.1, '#5d7dba', '#ffc598', '#8e7062'], [20, '#8f9fe0', .8, '#22305f', '#5b6396', '#3d4260'],
  [22, '#afc6ff', .52, '#101d47', '#46587f', '#343956'], [24, '#a6bcff', .45, '#101d47', '#46587f', '#343956']];

export class Sky {
  constructor(scene) {
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .05; this.sun.shadow.radius = 5;
    this.glow = new THREE.HemisphereLight('#fff', '#998', 1.3);
    scene.fog = new THREE.Fog('#cfe8f2', 150, 620);
    this.fog = scene.fog;
    this.u = { uNight: shared.uNight, uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uSun: shared.uSun, uSunColor: shared.uSunColor, uTime: shared.uTime };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }',
      fragmentShader: `uniform vec3 uTop, uLow, uSun, uSunColor; uniform float uTime, uNight; varying vec3 vD; ${NOISE}
      void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.);
        vec3 c = mix(uLow, uTop, smoothstep(-.02, .42, h)); float s = max(dot(d, uSun), 0.);
        c += uSunColor * (pow(s, 900.) * 1.5 + pow(s, 14.) * .16 + pow(s, 4.) * .065);
        if (d.y > .02) { vec2 p = d.xz / (d.y + .22) * 1.9 + uTime * .006; float k = fbm(p) + .35 * fbm(p * 3.1);
          c = mix(c, uLow * .35 + uSunColor * .22 + .32*(1.-uNight), smoothstep(.62, .86, k) * smoothstep(.02, .12, d.y) * .85);
          vec2 star = d.xz/(d.y+.5)*132.;
          float seed = hash(floor(star));
          float point = 1.-smoothstep(.02,.2,length(fract(star)-.5));
          c += uNight * step(.983,seed)*point*(.7+.25*sin(seed*1200.+uTime))*smoothstep(.03,.2,h);
          c += vec3(.8,.9,1.)*uNight*smoothstep(.9991,.9994,s);
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.sun, this.sun.target, this.glow, this.dome);
    this.focus = new THREE.Vector3(); this.reach = 0;
  }
  setHour(hour) {
    let i = 1;
    while (i < KEYS.length - 1 && KEYS[i][0] < hour) i++;
    const a = KEYS[i - 1], b = KEYS[i], f = Math.min(1, Math.max(0, (hour - a[0]) / (b[0] - a[0])));
    const tone = (k, to) => to.set(a[k]).lerp(new THREE.Color(b[k]), f);
    const power = a[2] + (b[2] - a[2]) * f, turn = Math.max(-1.35, Math.min(1.35,(hour-13)/7*1.25));
    shared.uNight.value = 1-THREE.MathUtils.smoothstep(power,.6,2.2);
    shared.uSun.value.set(Math.sin(turn) * .95, .28 + .62 * Math.cos(turn) ** 1.2, .55).normalize();
    tone(1, this.sun.color); this.sun.intensity = power;
    shared.uSunColor.value.copy(this.sun.color).multiplyScalar(power / 3);
    tone(3, this.u.uTop.value); tone(4, this.u.uLow.value);
    shared.uSky.value.copy(this.u.uTop.value).lerp(this.u.uLow.value, .55);
    this.fog.color.copy(this.u.uLow.value);
    this.glow.color.copy(this.u.uTop.value).lerp(new THREE.Color('#fff'), .45); tone(5, this.glow.groundColor);
    this.glow.intensity = .56 + power * .37;
    this.sun.shadow.intensity = .86;
    this.reach = 0;
  }
  /** Keep the shadows sharp around what the camera is looking at. Returns true when they must be redrawn. */
  follow(target, distance, orthographic=false) {
    // Keep a near village clear and move the haze out as the whole island fits.
    // Ortho zoom changes the projection but keeps the camera far from the board.
    this.fog.near = orthographic ? 500 : Math.max(16,distance*.88);
    this.fog.far = this.fog.near + Math.max(88,distance*1.72);
    const reach = Math.min(135, Math.max(22, distance * .95));
    if (this.reach && Math.abs(reach / this.reach - 1) < .18 && this.focus.distanceTo(target) < this.reach * .18) return false;
    this.reach = reach; this.focus.copy(target);
    this.sun.shadow.radius = THREE.MathUtils.clamp(180 / reach, 1.5, 5);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -reach; c.right = c.top = reach; c.near = 1; c.far = 420; c.updateProjectionMatrix();
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(shared.uSun.value, 200);
    return true;
  }
}
