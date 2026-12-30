// Sculpted town square for the Neighbor Center and the harbor, built from plain shapes of our own.
import * as THREE from 'three';
import { dress, shared } from './materials.js';

const mat = (color, o = {}) => dress(new THREE.MeshStandardMaterial({ color, roughness: .85, ...o }), { occlude: false, wind: o.wind });
const M = { stone: mat('#d9d2bf'), tile: mat('#c2b79d'), inlay: mat('#8fae9b'), wood: mat('#b98a56'), dark: mat('#8a6138'), cream: mat('#f4e8cb'), roof: mat('#6fa45a'), bark: mat('#8a6a4a'),
  leaf: mat('#58b9ae'), leaf2: mat('#7fd0bd'), red: mat('#d9705a'), glass: mat('#ffe9a8', { emissive: '#ffcf70', emissiveIntensity: .35 }) };

M.glass.onBeforeRender=()=>{ M.glass.emissiveIntensity=.18+shared.uNight.value*2.2; };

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
    const roof=rod(1.5,5.8,2,4,M.roof,1.2,4.2,-8.6,Math.PI/4);
    roof.scale.set(1.18,1,.77);
    box(2.35,3.9,2.32,M.cream,1.2,4.13,-6.86);
    for (const y of [3.3,5.91]) box(2.66,.18,2.66,M.wood,1.2,y,-6.86);
    rod(0,2.15,1.78,4,M.roof,1.2,6.91,-6.86,Math.PI/4);
    rod(.05,.1,.65,8,M.dark,1.2,7.95,-6.86);
    put(new THREE.IcosahedronGeometry(.18,1),M.glass,1.2,8.29,-6.86);
    for (const [r,c,z] of [[.96,M.dark,-5.66],[.83,M.glass,-5.59]]) {
      rod(r,r,.12,32,c,1.2,4.67,z).rotation.x=Math.PI/2;
    }
    box(.08,.69,.08,M.dark,1.2,4.99,-5.49);
    box(.54,.08,.08,M.dark,1.43,4.68,-5.49);
    for(const side of [-1,1]) {
      box(.19,2.89,.22,M.wood,1.2+side*1.08,1.85,-5.66);
      box(1.54,.2,.44,M.wood,1.2+side*2.8,1.25,-5.98);
      for(const z of [1,6]) {
        box(1.36,.44,4.6,M.cream,side*8.6,.59,z);
        for(let j=-1;j<=1;j++) put(new THREE.IcosahedronGeometry(.86,1),M.roof,side*8.6,.91,z+j*1.4);
      }
    }
    for(let j=0;j<8;j++) {
      const a=Math.PI*j/4;
      box(.25,.07,1.5,M.tile,2.7*Math.sin(a),.52,3.6+2.7*Math.cos(a),a);
    }
    rod(.5, .85, 5, 12, M.bark, -6.2, 2.7, -8.4);
    [[0, 6, 0, 2.5], [1.6, 5.3, .8, 1.7], [-1.5, 5.4, -.5, 1.8], [.3, 5.2, -1.6, 1.6], [-.4, 7.6, .3, 1.6]].forEach(([x, y, z, r], i) => put(new THREE.IcosahedronGeometry(r, 3), i % 2 ? M.leaf2 : M.leaf, -6.2 + x, y, -8.4 + z));
    for(let j=0;j<10;j++) {
      const a=j*2.4;
      put(new THREE.IcosahedronGeometry(.22,1),M.glass,-6.2+2.35*Math.cos(a),5.07+j*.26,-8.4+2.35*Math.sin(a));
    }
    rod(1.78,2,.47,16,M.inlay,-6.2,.53,-8.4);
    for (const x of [-1, 1]) for (const z of [-1.5, 11.5]) { rod(.09, .12, 2.4, 8, M.dark, x * 8.4, 1.5, z); put(new THREE.IcosahedronGeometry(.36, 2), M.glass, x * 8.4, 2.9, z); }
  } else {
    // The pier starts on the sand and runs out over the sea.
    g.position.set(cx, .1, cz);
    for (let z = -D / 2 + .3; z < D / 2; z += .62) box(7, .16, .54, z % 1.24 < .62 ? M.wood : M.dark, 0, 0, z);
    for (let x = -W / 2 + .3; x < W / 2; x += .62) box(.54, .16, 7, M.wood, x, .02, 5.2);
    for (let z=-D/2+1;z<D/2;z+=3) for (const x of [-3.4,3.4]) {
      rod(.17,.2,3.4,10,M.dark,x,-.95,z);
      rod(.22,.22,.12,10,M.cream,x,.68,z);
      if(z+3<Math.min(2,D/2)) {
        const rope=new THREE.QuadraticBezierCurve3(new THREE.Vector3(x,.63,z),
          new THREE.Vector3(x,-.04,z+1.5),new THREE.Vector3(x,.63,z+3));
        put(new THREE.TubeGeometry(rope,8,.04,5,false),M.cream,0,0,0);
      }
    }
    for(const x of [-5.37,5.37]) {
      const z=-D/2+4.8;
      for(const [r,y,c] of [[1,-.53,M.red],[.97,-.24,M.cream],[.82,-.2,M.wood]]) {
        rod(r,r*.76,.36,12,c,x,y,z).scale.z=2.2;
      }
      rod(.052,.08,3.44,8,M.dark,x,1.68,z);
      const sail=new THREE.Shape([new THREE.Vector2(0,0),new THREE.Vector2(1.65,0),new THREE.Vector2(0,2.68)]);
      put(new THREE.ExtrudeGeometry(sail,{depth:.035,bevelEnabled:false}),M.cream,x,.59,z,-1.18);
    }
    for (const x of [-7.6, 7.6]) for (const z of [2, 8.4]) rod(.17, .2, 3.4, 10, M.dark, x, -.95, z);
    box(4, 2.4, 3.2, M.cream, -4.8, 1.28, 5.4); box(1.1, 1.7, .1, M.dark, -4.8, .95, 3.76);
    const roof = put(new THREE.ConeGeometry(3.4, 1.6, 4), M.red, -4.8, 3.2, 5.4, Math.PI / 4); roof.scale.set(1.05, 1, .9);
    rod(.1, .13, 3, 8, M.dark, 3, 1.5, -D / 2 + 1); put(new THREE.IcosahedronGeometry(.42, 2), M.glass, 3, 3.1, -D / 2 + 1);
  }
  return g;
}
