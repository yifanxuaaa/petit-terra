// Roads and objects in 3D, built from plain shapes of our own. Plants are drawn as instances, so
// thousands of them cost only a few draw calls.
import * as THREE from 'three';
import { Mesh, mix, noise, rgb } from './mesh.js';
import { dress } from './materials.js';

export const COLOR = { green: '#6cbb4c', pink: '#f59fc0', red: '#e2534d', orange: '#f2913d', yellow: '#f7cf46', white: '#fbf7ee', blue: '#6fa8ec', purple: '#a582d8', brown: '#a9784d', teal: '#58b9ae' };
export const ROAD = [null, '#e6b578', '#c98263', '#a9adac', '#9b6e49'];
const ROOF = { ...COLOR, green: '#6fa45a', white: '#dfe3ea', brown: '#8a6750', yellow: '#e8b94c' };
const FAMILY_TINT = { tree: 'green', fruit: 'red', pine: 'green', flower: 'pink', bush: 'green', hedge: 'green', crop: 'green' };

/** Join coloured shapes into one geometry. */
function join(parts) {
  const p = [], n = [], c = [];
  for (const [geo, color] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo, k = rgb(color);
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) c.push(...k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}
const ball = (r, x, y, z, flat = 1, d = 2) => new THREE.IcosahedronGeometry(r, d).scale(1, flat, 1).translate(x, y, z);
const rod = (a, b, h, x, y, z, n = 7) => new THREE.CylinderGeometry(a, b, h, n).translate(x, y + h / 2, z);
const cube = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cone = (r, h, x, y, z, n = 10) => new THREE.ConeGeometry(r, h, n).translate(x, y + h / 2, z);
const W = '#ffffff', SHADE = '#e4e4e4', BARK = '#8a6545', LEAF = '#5da844';
const spots = [[-.26, -.22], [.24, -.27], [0, .02], [-.27, .25], [.27, .24]];

// `own` keeps its colours; `tint` takes the colour of the object.
const SHAPES = {
  tree: { own: [[rod(.1, .16, 1.1, 0, 0, 0), BARK]], tint: [[ball(.72, 0, 1.75, 0, .92), W], [ball(.5, .42, 1.42, .16, .9), SHADE], [ball(.5, -.4, 1.45, -.14, .9), SHADE], [ball(.46, -.08, 2.2, .06, .9), W]] },
  fruit: { own: [[rod(.1, .16, 1.1, 0, 0, 0), BARK], [ball(.74, 0, 1.75, 0, .92), LEAF], [ball(.5, .42, 1.42, .16, .9), '#549c3d'], [ball(.5, -.4, 1.45, -.14, .9), '#549c3d']],
    tint: [[.5, 1.5, .52], [-.45, 1.75, .5], [.1, 2.05, .6], [.72, 1.75, -.1], [-.7, 1.5, -.1], [0, 1.45, -.72]].map(([x, y, z]) => [ball(.13, x, y, z, 1, 1), W]) },
  pine: { own: [[rod(.09, .14, .6, 0, 0, 0), BARK]], tint: [[cone(.74, 1.1, 0, .45, 0), SHADE], [cone(.58, 1, 0, 1.05, 0), W], [cone(.4, .95, 0, 1.65, 0), W]] },
  flower: { own: [...spots.map(([x, z]) => [rod(.02, .025, .3, x, 0, z, 4), '#4f9a3d']), [ball(.2, 0, .04, 0, .5, 1), '#5fae48']], tint: spots.map(([x, z], i) => [ball(.135, x, .36 + .05 * (i % 2), z, .7, 1), i % 2 ? W : SHADE]) },
  bush: { own: [], tint: [[ball(.4, 0, .28, 0, .85), W], [ball(.27, .2, .2, .18, .85, 1), SHADE], [ball(.27, -.2, .2, -.16, .85, 1), SHADE]] },
  hedge: { own: [], tint: [[cube(1, .72, .86, 0, 0, 0), W]] },
  crop: { own: spots.filter((_, i) => i !== 2).map(([x, z]) => [cone(.13, .34, x, .02, z, 6), '#6fb04a']), tint: spots.filter((_, i) => i !== 2).map(([x, z]) => [ball(.09, x, .32, z, 1, 1), W]) },
  fence: { own: [[cube(.12, .62, .12, -.34, 0, 0), '#c79c68'], [cube(.12, .62, .12, .34, 0, 0), '#c79c68'], [cube(1, .1, .07, 0, .2, 0), '#d9b17c'], [cube(1, .1, .07, 0, .42, 0), '#d9b17c']], tint: [] },
  lamp: { own: [[rod(.05, .09, 1.7, 0, 0, 0), '#6b5a4a'], [ball(.2, 0, 1.85, 0), '#ffeeb8']], tint: [] },
  bench: { own: [[cube(1.7, .1, .5, 0, .34, 0), '#c0905a'], [cube(1.7, .4, .08, 0, .5, -.24), '#c0905a'], [cube(.1, .36, .44, -.7, 0, 0), '#7a5a3c'], [cube(.1, .36, .44, .7, 0, 0), '#7a5a3c']], tint: [] },
  fountain: { own: [[rod(.92, .98, .36, 0, 0, 0, 24), '#d6cfbd'], [rod(.78, .78, .02, 0, .36, 0, 24), '#7cc9e8'], [rod(.14, .2, .8, 0, .3, 0, 12), '#d6cfbd'], [rod(.42, .12, .16, 0, 1, 0, 18), '#d6cfbd'], [rod(.34, .34, .02, 0, 1.16, 0, 18), '#9fdcf2']], tint: [] },
};

const plain = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }));
const leafy = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { wind: .035 });
const roads = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
const ready = {};

export class Things {
  constructor(root) { this.group = new THREE.Group(); root.add(this.group); }

  show(t) {
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) o.geometry.dispose(); });
    this.group.clear();
    const road = buildRoads(t);
    if (road.i.length) { const o = new THREE.Mesh(road.geometry(), roads); o.receiveShadow = true; this.group.add(o); }
    const kinds = new Map(), single = [];
    for (const i of t.items) { if (SHAPES[i.kind]) kinds.set(i.kind, [...(kinds.get(i.kind) ?? []), i]); else single.push(i); }
    for (const [kind, list] of kinds) for (const part of ['own', 'tint']) if (SHAPES[kind][part].length) this.#many(kind, part, list, t);
    const solid = [];
    for (const i of single) solid.push(i.kind === 'bridge' ? bridge(i, t) : i.kind === 'ramp' ? ramp(i, t) : house(i, t));
    if (solid.length) {
      const o = new THREE.Mesh(merge(solid), plain); o.castShadow = o.receiveShadow = true; this.group.add(o);
    }
  }

  #many(kind, part, list, t) {
    const geo = ready[kind + part] ??= join(SHAPES[kind][part]);
    const mesh = new THREE.InstancedMesh(geo, ['tree', 'fruit', 'pine', 'flower', 'bush', 'crop'].includes(kind) ? leafy : plain, list.length), o = new THREE.Object3D(), c = new THREE.Color();
    const natural = !['hedge', 'fence', 'bench', 'lamp', 'fountain'].includes(kind);
    list.forEach((i, n) => {
      const r = noise(i.x, i.y), [w, h] = i.size;
      o.position.set(i.x + .5 + w / 2, t.lv(i.x, i.y), i.y + .5 + h / 2);
      o.rotation.y = natural ? r * 6.28 : -(i.turn ?? 0) * Math.PI / 2;
      o.scale.setScalar(natural ? .92 + noise(i.y, i.x) * .2 : 1); o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix);
      if (part === 'tint') mesh.setColorAt(n, c.set(kind === 'pine' && (i.color ?? 'green') === 'green' ? '#3f8f56' : COLOR[i.color ?? FAMILY_TINT[kind]] ?? W).multiplyScalar(.94 + r * .12));
    });
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.group.add(mesh);
  }
}

/** Road tiles lie on the object grid, half a tile down and right of the land's. */
function buildRoads(t) {
  const m = new Mesh(), at = (x, y) => t.inside(x, y) ? t.road[t.at(x, y)] : 0, up = [0, 1, 0];
  const quad = (x0, z0, x1, z1, h, c) => m.quad(m.v(x0, h, z0, ...up, c), m.v(x1, h, z0, ...up, c), m.v(x1, h, z1, ...up, c), m.v(x0, h, z1, ...up, c));
  for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) {
    const kind = at(x, y);
    if (!kind) continue;
    const h = t.lv(x, y) + .025, base = rgb(ROAD[kind]), low = mix(base, rgb('#5d4630'), .32), X = x + .5, Z = y + .5;
    quad(X, Z, X + 1, Z + 1, h, kind === 1 ? base.map((v) => v * (.985 + noise(x, y) * .03)) : low);
    if (kind === 1) for (let k = 0; k < 3; k++) { const a = noise(x + k, y * 3), b = noise(y + k * 5, x), s = .05 + .07 * noise(x * k, y); quad(X + a * .85, Z + b * .85, X + a * .85 + s, Z + b * .85 + s, h + .006, mix(base, low, .45)); }
    if (kind === 2) for (let r = 0; r < 4; r++) for (let k = -1; k < 2; k++) { const a = Math.max(0, k * .5 + (r % 2) * .25), b = Math.min(1, k * .5 + (r % 2) * .25 + .46); if (b - a > .05) quad(X + a + .02, Z + r * .25 + .02, X + b, Z + r * .25 + .23, h + .012, base.map((v) => v * (.88 + noise(x * 4 + k, y * 4 + r) * .26))); }
    if (kind === 3) for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) { const i = .03 + noise(x * 2 + k, y * 2 + r) * .05; quad(X + k * .5 + i, Z + r * .5 + i, X + k * .5 + .5 - i, Z + r * .5 + .5 - i, h + .012, base.map((v) => v * (.9 + noise(x * 2 + k + 9, y * 2 + r) * .22))); }
    if (kind === 4) for (let r = 0; r < 3; r++) quad(X + .04, Z + r / 3 + .06, X + .96, Z + r / 3 + .24, h + .03, base.map((v) => v * 1.12));
    // A darker rim where the road meets the grass.
    if (kind !== 4) for (const [dx, dy, a, b, c, d] of [[-1, 0, 0, 0, .07, 1], [1, 0, .93, 0, 1, 1], [0, -1, 0, 0, 1, .07], [0, 1, 0, .93, 1, 1]]) if (!at(x + dx, y + dy)) quad(X + a, Z + b, X + c, Z + d, h + .015, low);
  }
  return m;
}

function merge(list) {
  const g = new THREE.BufferGeometry();
  for (const [name, n] of [['position', 3], ['normal', 3], ['color', 3]]) {
    const all = new Float32Array(list.reduce((s, q) => s + q.attributes[name].array.length, 0));
    let from = 0;
    for (const q of list) { all.set(q.attributes[name].array, from); from += q.attributes[name].array.length; }
    g.setAttribute(name, new THREE.BufferAttribute(all, n));
  }
  return g;
}
const stand = (geo, i, y) => geo.rotateY(-(i.turn ?? 0) * Math.PI / 2).translate(i.x + .5 + i.size[0] / 2, y, i.y + .5 + i.size[1] / 2);

/** A pitched roof: `w` across, `d` deep, ridge along x. */
function gable(w, h, d, x, y, z) {
  const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(x, y, z);
}
function house(i, t) {
  const turned = (i.turn ?? 0) % 2, w = turned ? i.size[1] : i.size[0], d = turned ? i.size[0] : i.size[1], big = i.kind === 'shop', roof = ROOF[i.color ?? 'orange'], dark = '#' + new THREE.Color(roof).multiplyScalar(.8).getHexString();
  const W0 = w - .8, D = d - 1.5, tall = big ? 2.6 : 2, wall = big ? '#f3dfb8' : '#f7ecd3', p = [];
  p.push([cube(w - .3, .16, d - .3, 0, 0, 0), '#d8c39a'], [cube(W0, tall, D, 0, .14, -.3), wall], [cube(W0 + .06, .3, D + .06, 0, .14, -.3), '#b99b78']);
  if (i.kind === 'gallery') p.push([ball(Math.min(W0, D) / 2 + .1, 0, tall, -.3, .8, 3), roof], [ball(.22, 0, tall + Math.min(W0, D) * .42 + .1, -.3), '#ffeeb8']);
  else p.push([gable(W0 + .6, big ? 2.2 : 1.7, D + .8, 0, tall + .1, -.3), roof], [cube(W0 + .7, .12, .16, 0, tall + .04, D / 2 + .1), dark], [cube(W0 + .7, .12, .16, 0, tall + .04, -D / 2 - .7), dark], [cube(.42, 1.3, .42, W0 / 2 - .7, tall + .7, -.9), '#b98a72']);
  const face = D / 2 - .3;
  p.push([cube(.86, 1.42, .1, 0, .16, face + .03), '#8b5f3c'], [ball(.05, .26, .85, face + .1, 1, 1), '#f3cf6a'], [cube(1.3, .1, .6, 0, 1.68, face + .3), dark], [cube(1.1, .1, .5, 0, .12, face + .35), '#cbb391']);
  for (const x of [-W0 / 2 + .72, W0 / 2 - .72]) p.push([cube(.8, .74, .08, x, .86, face + .01), '#ffffff'], [cube(.64, .58, .1, x, .94, face + .02), '#a9dcee'], [cube(.8, .2, .24, x, .66, face + .12), '#a87a4e'], [ball(.14, x - .2, .92, face + .14, .8, 1), COLOR.pink], [ball(.14, x + .2, .92, face + .14, .8, 1), COLOR.yellow]);
  if (big) for (let k = 0; k < 8; k++) p.push([cube(W0 / 8, .12, 1, -W0 / 2 + W0 / 16 + k * W0 / 8, 2, face + .5), k % 2 ? '#fff6e4' : roof]);
  return stand(join(p), i, t.lv(i.x, i.y));
}
function bridge(i, t) {
  const turned = (i.turn ?? 0) % 2, w = turned ? i.size[1] : i.size[0], long = (turned ? i.size[0] : i.size[1]) + 1.5, n = Math.round(long / .3), p = [];
  // Its height comes from the bank just past its end.
  const bank = turned ? t.lv(i.x - 1, i.y) : t.lv(i.x, i.y - 1), rise = (z) => .08 + .5 * Math.cos(Math.PI * z / long);
  for (let k = 0; k < n; k++) { const z = (k + .5) / n * long - long / 2; p.push([cube(w, .1, long / n - .04, 0, rise(z), z), k % 2 ? '#c99a62' : '#bb8b55']); }
  for (const x of [-w / 2 + .06, w / 2 - .06]) for (let k = 0; k <= 6; k++) { const z = (k / 6 - .5) * (long - .2); p.push([cube(.13, .72, .13, x, rise(z), z), '#8a6138']); if (k) p.push([cube(.09, .1, long / 6 + .03, x, (rise(z) + rise(z - long / 6)) / 2 + .55, z - long / 12), '#a97a4a']); }
  return stand(join(p), i, bank);
}
function ramp(i, t) {
  // Steps climb from the low end to where the land rises, then a level landing runs on.
  const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][i.turn ?? 0], turned = (i.turn ?? 0) % 2, w = turned ? i.size[1] : i.size[0], long = turned ? i.size[0] : i.size[1];
  let x = dx > 0 ? i.x : dx < 0 ? i.x + i.size[0] : i.x, y = dy > 0 ? i.y : dy < 0 ? i.y + i.size[1] : i.y, n = 0;
  const low = t.lv(x - dx, y - dy);
  while (n < 4 && t.lv(x, y) === low) { x += dx; y += dy; n++; }
  const run = Math.max(.5, n - .5), p = [], steps = 5;
  for (let k = 0; k < steps; k++) p.push([cube(w - .24, (k + 1) / steps + .04, run / steps, 0, 0, long / 2 - run * (k + .5) / steps), k % 2 ? '#d5cdb9' : '#c6bda7']);
  if (long > run) p.push([cube(w - .24, .06, long - run, 0, 1, -run / 2), '#cfc6b1']);
  for (const s of [-1, 1]) for (let k = 0; k < steps; k++) p.push([cube(.14, (k + 1) / steps + .16, run / steps + .01, s * (w / 2 - .07), 0, long / 2 - run * (k + .5) / steps), '#a89f8a']);
  return stand(join(p), i, low);
}
