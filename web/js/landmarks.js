// Simple stand-ins for the Neighbor Center and the harbor, built from plain shapes of our own.
import * as THREE from 'three';
import { dress } from './materials.js';

const mat = (color, o = {}) => dress(new THREE.MeshStandardMaterial({ color, roughness: .85, ...o }), { occlude: false, wind: o.wind });
const M = { stone: mat('#d9d2bf'), tile: mat('#c2b79d'), inlay: mat('#8fae9b'), wood: mat('#b98a56'), dark: mat('#8a6138'), cream: mat('#f4e8cb'), roof: mat('#6fa45a'), bark: mat('#8a6a4a'),
  leaf: mat('#58b9ae'), leaf2: mat('#7fd0bd'), red: mat('#d9705a'), glass: mat('#ffe9a8', { emissive: '#ffcf70', emissiveIntensity: .35 }) };

export function landmark(m, t) {
  const g = new THREE.Group(), W = m.width, D = m.height;
  const cx = m.x + .5 + W / 2, cz = m.y + .5 + D / 2, put = (geo, material, x, y, z, turn = 0) => {
    const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); o.rotation.y = turn; o.castShadow = o.receiveShadow = true; g.add(o); return o;
  };
  const box = (w, h, d, ...rest) => put(new THREE.BoxGeometry(w, h, d), ...rest), rod = (r, R, h, n, ...rest) => put(new THREE.CylinderGeometry(r, R, h, n), ...rest);
  if (m.id === 'center') {
    g.position.set(cx, t.lv(Math.floor(cx), Math.floor(cz)), cz);
    box(W - .3, .3, D - .3, M.tile, 0, .1, 0); box(W - 1.6, .3, D - 1.6, M.stone, 0, .2, 0);
    for (const [r, c, y] of [[7.2, M.tile, .37], [6.5, M.stone, .4], [4.4, M.inlay, .43], [3.7, M.stone, .46], [1.5, M.inlay, .49]]) rod(r, r, .06, 56, c, 0, y, 3.6);
    box(8, 3, 5, M.cream, 1.2, 1.8, -8.6); box(2, 2, .2, M.dark, 1.2, 1.35, -6.08);
    for (const x of [-1.6, 4]) box(1.3, 1.1, .2, M.glass, x, 1.9, -6.08);
    const roof = rod(3.7, 3.7, 9.4, 40, M.roof, 1.2, 3.15, -8.6); roof.rotation.z = Math.PI / 2; roof.scale.set(.62, 1, 1);
    rod(.5, .85, 5, 12, M.bark, -6.2, 2.7, -8.4);
    [[0, 6, 0, 2.5], [1.6, 5.3, .8, 1.7], [-1.5, 5.4, -.5, 1.8], [.3, 5.2, -1.6, 1.6], [-.4, 7.6, .3, 1.6]].forEach(([x, y, z, r], i) => put(new THREE.IcosahedronGeometry(r, 3), i % 2 ? M.leaf2 : M.leaf, -6.2 + x, y, -8.4 + z));
    for (const x of [-1, 1]) for (const z of [-1.5, 11.5]) { rod(.09, .12, 2.4, 8, M.dark, x * 8.4, 1.5, z); put(new THREE.IcosahedronGeometry(.36, 2), M.glass, x * 8.4, 2.9, z); }
  } else {
    // The pier starts on the sand and runs out over the sea.
    g.position.set(cx, .1, cz);
    for (let z = -D / 2 + .3; z < D / 2; z += .62) box(7, .16, .54, z % 1.24 < .62 ? M.wood : M.dark, 0, 0, z);
    for (let x = -W / 2 + .3; x < W / 2; x += .62) box(.54, .16, 7, M.wood, x, .02, 5.2);
    for (let z = -D / 2 + 1; z < D / 2; z += 3) for (const x of [-3.4, 3.4]) rod(.17, .2, 3.4, 10, M.dark, x, -.95, z);
    for (const x of [-7.6, 7.6]) for (const z of [2, 8.4]) rod(.17, .2, 3.4, 10, M.dark, x, -.95, z);
    box(4, 2.4, 3.2, M.cream, -4.8, 1.28, 5.4); box(1.1, 1.7, .1, M.dark, -4.8, .95, 3.76);
    const roof = put(new THREE.ConeGeometry(3.4, 1.6, 4), M.red, -4.8, 3.2, 5.4, Math.PI / 4); roof.scale.set(1.05, 1, .9);
    rod(.1, .13, 3, 8, M.dark, 3, 1.5, -D / 2 + 1); put(new THREE.IcosahedronGeometry(.42, 2), M.glass, 3, 3.1, -D / 2 + 1);
  }
  return g;
}
