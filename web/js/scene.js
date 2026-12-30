// The 3D planet. Land and water are kept per 16x16 area so an edit rebuilds only what it touched.
import * as THREE from 'three';
import { BED, CHUNK, PAD, SEA_LEVEL } from './terrain.js';
import { GREENS, buildBeach, buildLand, buildWater } from './land.js';
import { Mesh, noise } from './mesh.js';
import { LOW, TALL, dress, field, shared, waterMaterial } from './materials.js';
import { landmark } from './landmarks.js';
import { Things, COLOR } from './things.js';

// Bake footprint shadows and warm pools of light in map coordinates once per edit.
function contactMap(t) {
  const w=t.W*4,h=t.H*4, pixels=new Uint8Array(w*h*4);
  function spot(x,y,a,b,channel) {
    for(let v=Math.max(0,Math.floor((y-b)*4));v<Math.min(h,(y+b)*4);v++)
      for(let u=Math.max(0,Math.floor((x-a)*4));u<Math.min(w,(x+a)*4);u++) {
        const d=((u+.5-4*x)/(4*a))**2+((v+.5-4*y)/(4*b))**2, k=4*(v*w+u)+channel;
        if(d<1) pixels[k]=Math.max(pixels[k],255*(1-d)**2);
      }
  }
  for (const i of t.items) {
    const [a,b]=i.size,x=i.x+.5+a/2,y=i.y+.5+b/2;
    if (['bridge','ramp'].includes(i.kind)) continue;
    spot(x,y,.58+a*.75,.58+b*.75,0);
    if (i.kind==='lamp') spot(x,y,2.25,2.25,1);
    if (['house','shop','home','gallery'].includes(i.kind)) {
      const angle=i.turn*Math.PI/2;
      spot(x-Math.sin(angle)*a/2,y+Math.cos(angle)*b/2,2.3,2.3,1);
    }
  }
  // B and A hold filtered distance hints on the two different tile grids.
  for(let y=0;y<t.H;y++) for(let x=0;x<t.W;x++) {
    if(t.road[t.at(x,y)]) spot(x+1,y+1,1.16,1.16,2);
    if(t.isBeach(x,y) && [[1,0],[-1,0],[0,1],[0,-1]].some(([a,b])=>!t.isBeach(x+a,y+b)))
      spot(x+.5,y+.5,1.96,1.96,3);
  }
  const tex=new THREE.DataTexture(pixels,w,h,THREE.RGBAFormat);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

// RGB stores the silhouette colour, A stores the highest reflecting surface.
// Empty texels can use blue for distance from the nearest waterfall impact.
export function shoreline(t,chunks) {
  const w=t.W*4,h=t.H*4,pixels=new Uint8Array(w*h*4);
  function stamp(x,z,a,b,top,color) {
    const c=new THREE.Color(color);
    for(let y=Math.max(0,Math.floor((z-b)*4));y<Math.min(h,(z+b)*4);y++)
      for(let u=Math.max(0,Math.floor((x-a)*4));u<Math.min(w,(x+a)*4);u++) {
        const r=((u+.5-4*x)/(4*a))**2+((y+.5-4*z)/(4*b))**2;
        if(r>=1) continue;
        const k=4*(y*w+u);
        if(top==null) {
          if(!pixels[k+3]) pixels[k+2]=Math.max(pixels[k+2],255*(1-Math.sqrt(r)));
        } else {
          const height=Math.min(255,(top+1-1.1*r)*15);
          if(height>pixels[k+3]) pixels.set([255*c.r,255*c.g,255*c.b,height],k);
        }
      }
  }
  for(const i of t.items) {
    const tree=['tree','pine','fruit'].includes(i.kind);
    if(!tree && !['shop','gallery','house','home','bridge','lamp'].includes(i.kind)) continue;
    const [a,b]=i.size;
    const color=tree ? (i.color==='pink'?'#ef98ae':'#367c55') :
      i.kind==='bridge'?'#915f42':i.kind==='lamp'?'#ffdb79':COLOR[i.color]??'#ce8158';
    const height=i.kind==='bridge'?1.4:i.kind==='lamp'?2.3:tree?3.4:4.2;
    stamp(i.x+.5+a/2,i.y+.5+b/2,tree?1.42:a*.6,tree?1.42:b*.6,i.base+height,color);
  }
  for(const chunk of chunks.values()) for(const [x,,z] of chunk.splashes) stamp(x,z,2,2,null,0);
  const tex=new THREE.DataTexture(pixels,w,h);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

export class Planet {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.ground = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { ground: true });
    this.tex = { uShore: {value:null}, uReflect: {value:false}, uEdge: { value: null }, uSand: { value: null } };
    this.pool = waterMaterial('pool', this.tex); this.fall = waterMaterial('fall', this.tex); this.seaMat = waterMaterial('sea', this.tex);
    this.blade = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), { wind: .3, upright: true });
    this.chunks = new Map();
    this.fixed = new THREE.Group();
    this.root.add(this.fixed);
    this.mist = this.#mist();
    this.root.add(this.mist);
    const sheet = new THREE.PlaneGeometry(1500, 1500, 180, 180).rotateX(-Math.PI / 2);
    sheet.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(sheet.attributes.position.count * 3).fill(1), 3));
    this.sea = new THREE.Mesh(sheet, this.seaMat);
    this.sea.position.y = SEA_LEVEL; this.sea.receiveShadow = true; this.sea.frustumCulled = false; this.sea.renderOrder = 1;
    this.root.add(this.sea);
    this.tuft = this.#tuft();
    this.blooms = this.#wildflowers();
    this.things = new Things(this.root);
  }

  show(t) {
    const old = this.t, same = old && old.W === t.W && old.H === t.H && old.planet === t.planet;
    this.t = t;
    shared.uSize.value.set(t.W, t.H);
    shared.uOrigin.value.set(...t.origin);
    this.#texture(shared.uContact, contactMap(t));
    this.#texture(shared.uHeights, field(t.W, t.H, 1, (x, y) => ((t.isWater(x | 0, y | 0) ? t.lv(x | 0, y | 0) - BED : t.isBeach(x | 0, y | 0) ? t.sand(x, y) : t.lv(x | 0, y | 0)) + LOW) / TALL));
    this.#texture(this.tex.uEdge, field(t.W, t.H, 4, (x, y) => this.#toBank(x, y)));
    if (!same) {
      this.#clear();
      this.#texture(this.tex.uSand, field(t.W + 2 * PAD, t.H + 2 * PAD, 2, (x, y) => (t.sand(x - PAD, y - PAD) + 2.4) / 2.4));
      this.sea.position.x = t.W / 2; this.sea.position.z = t.H / 2;
    }
    if (!same || this.#beachChanged(old)) {
      this.beach?.removeFromParent(); this.beach?.geometry.dispose();
      this.beach = this.#add(buildBeach(t), this.ground, this.root);
    }
    let built = 0;
    for (let cy = 0; cy * CHUNK < t.H; cy++) for (let cx = 0; cx * CHUNK < t.W; cx++) if (!same || this.#changed(old, cx, cy)) { this.#chunk(cx, cy); built++; }
    this.fixed.traverse(o=>o.geometry?.dispose());
    this.fixed.clear();
    for (const m of t.landmarks) this.fixed.add(landmark(m, t));
    this.things.show(t);
    this.#texture(this.tex.uShore,shoreline(t,this.chunks));
    this.#splash();
    return built;
  }

  #texture(slot, tex) { slot.value?.dispose(); slot.value = tex; }
  #add(mesh, material, to, cast = false) {
    const o = new THREE.Mesh(mesh.geometry(), material);
    o.castShadow = cast; o.receiveShadow = true;
    to.add(o);
    return o;
  }
  #clear() { for (const c of this.chunks.values()) this.#drop(c); this.chunks.clear(); }
  #drop(c) { c.group.removeFromParent(); c.group.children.forEach((o) => { if (o.isInstancedMesh) o.dispose(); else o.geometry.dispose(); }); }
  #beachChanged(old) { for (let i = 0; i < old.kind.length; i++) if (old.zones[i] !== 2 && (old.kind[i] === 0) !== (this.t.kind[i] === 0)) return true; return false; }
  /** An area is stale when any of its tiles, or a tile touching it, is different. */
  #changed(old, cx, cy) {
    const t = this.t;
    for (let y = Math.max(0, cy * CHUNK - 1); y < Math.min(t.H, (cy + 1) * CHUNK + 1); y++)
      for (let x = Math.max(0, cx * CHUNK - 1); x < Math.min(t.W, (cx + 1) * CHUNK + 1); x++) { const i = t.at(x, y); if (old.kind[i] !== t.kind[i] || old.level[i] !== t.level[i] || old.cover[i] !== t.cover[i] || old.corners['land:'+i] !== t.corners['land:'+i]) return true; }
    return false;
  }

  #chunk(cx, cy) {
    const key = `${cx},${cy}`, t = this.t, box = [cx * CHUNK, cy * CHUNK, Math.min(t.W, (cx + 1) * CHUNK), Math.min(t.H, (cy + 1) * CHUNK)];
    if (this.chunks.has(key)) this.#drop(this.chunks.get(key));
    const group = new THREE.Group(), falls = new Mesh(), splashes = [];
    const { solid, wet } = buildLand(t, ...box);
    buildWater(t, ...box, wet, falls, splashes);
    if (solid.i.length) this.#add(solid, this.ground, group, true);
    if (wet.i.length) this.#add(wet, this.pool, group).renderOrder = 2;
    if (falls.i.length) this.#add(falls, this.fall, group).renderOrder = 3;
    this.#grass(box,group);
    this.root.add(group);
    this.chunks.set(key, { group, splashes });
  }

  /** Distance to the bank: 0 at the edge of a pool, 1 from one tile in. */
  #toBank(px, py) {
    const t = this.t, x = Math.floor(px), y = Math.floor(py);
    if (!t.isWater(x, y)) return 0;
    let best = 1;
    for (let b = y - 1; b <= y + 1; b++) for (let a = x - 1; a <= x + 1; a++) {
      if (t.isWater(a, b) || t.solid(a, b) < t.lv(x, y) - BED) continue;
      best = Math.min(best, Math.hypot(Math.max(a - px, 0, px - a - 1), Math.max(b - py, 0, py - b - 1)));
    }
    return best;
  }

  #tuft() {
    const m = new Mesh();
    for (let i=0;i<7;i++) {
      const a=i*2.4, dx=Math.cos(a), dz=Math.sin(a);
      const x=dx*.055,z=dz*.055,h=.12+.11*noise(i,19);
      const v=(side,lean,rise,tone)=>m.v(x-dz*side+dx*lean,h*rise,z+dx*side+dz*lean,0,1,0,tone);
      const foot=[.56,.68,.61], mid=[1.03,1.05,.95];
      const p=v(-.034,0,-.08,foot),q=v(.034,0,-.08,foot);
      const l=v(-.023,.048,.64,mid),r=v(.023,.048,.64,mid);
      m.quad(p,q,r,l);
      m.tri(l,r,v(0,.128,1,[1.44,1.28,.94]));
    }
    return m.geometry();
  }

  #wildflowers() {
    const m=new Mesh();
    for(let i=0;i<3;i++) {
      const x=.13*Math.cos(i*2.4),z=.13*Math.sin(i*2.4),h=.14+.08*noise(i,27);
      const leaf=[.18,.36,.068], white=[1,1,1];
      m.tri(m.v(x-.013,0,z,0,1,0,leaf),m.v(x+.013,0,z,0,1,0,leaf),m.v(x,h,z,0,1,0,leaf));
      const center=m.v(x,h,z,0,1,0,[1,.55,.08]);
      for(let j=0;j<5;j++){
        const tip=a=>m.v(x+.071*Math.cos(a),h+.024,z+.071*Math.sin(a),0,1,0,white);
        m.tri(center,tip(j*1.257),tip(j*1.257+1.12));
      }
    }
    return m.geometry();
  }

  #grass([x0,y0,x1,y1],group) {
    const t=this.t, grass=[], flowers=[];
    const place=(x,z,h,r,edge=false)=>{
      if(t.cover[t.at(Math.floor(x-.5),Math.floor(z-.5))] ||
        t.landmarks.some(m=>x>m.x+.2 && x<m.x+m.width+.8 && z>m.y+.2 && z<m.y+m.height+.8)) return;
      grass.push([x,h,z,r,edge]);
      if(!edge && r>.96) flowers.push([x,h,z,noise(z,x)]);
    };
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      if(t.isBeach(x,y)||t.isWater(x,y)) continue;
      const h=t.lv(x,y), patch=Math.sin(x*.46+2*Math.sin(y*.35))+Math.cos(y*.5+1.8*Math.cos(x*.21));
      const count=patch>1 ? 6 : patch>.12 ? 3 : noise(x,y)>.54 ? 1 : 0;
      for(let k=0;k<count;k++) {
        const px=x+.15+noise(x+7*k,y+1)*.7,pz=y+.15+noise(x+3,y+13*k)*.7;
        place(px,pz,h,noise(px,pz));
      }
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        if(t.solid(x+dx,y+dz)>=h) continue;
        for(let k=0;k<3;k++) {
          const r=noise(x+k*5+dz,y+dx), s=(k-1)*.23+.13*(r-.5);
          place(x+.5+.45*dx+s*dz,y+.5+.45*dz+s*dx,h,r,true);
        }
      }
    }
    for (const spots of [grass,flowers]) {
      if(!spots.length) continue;
      const bloom=spots===flowers, mesh=new THREE.InstancedMesh(bloom?this.blooms:this.tuft,this.blade,spots.length);
      const o=new THREE.Object3D(),c=new THREE.Color();
      spots.forEach(([x,h,z,r,edge],i)=>{
        o.position.set(x,h,z);o.rotation.y=r*6.28;o.scale.setScalar(edge ? .75+r*.38:.76+r*.69);o.updateMatrix();
        mesh.setMatrixAt(i,o.matrix);
        mesh.setColorAt(i,bloom ? c.set(r<.66?'#fff9da':'#ffdc72') : c.setRGB(...GREENS[h]).multiplyScalar(.82+r*.24));
      });
      mesh.receiveShadow=true;
      mesh.userData.grass=true;
      group.add(mesh);
    }
  }

  /** Airborne spray at the foot of every waterfall. */
  #mist() {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...shared, uPx: { value: 800 } },
      vertexShader: `uniform float uTime, uBend, uPx; uniform vec2 uFocus; attribute vec4 aSeed; varying float vA;
        void main(){ float k = fract(uTime * (.35 + aSeed.z * .3) + aSeed.w); vec3 p = position; p.xz += aSeed.xy * k * 1.17; p.y += .1 + k * (1. - k) * 2.1 * (.5 + aSeed.z);
        vec2 d = p.xz - uFocus; p.y -= uBend * dot(d, d); vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = uPx * (.22 + k * .5) / -mv.z; vA = (1. - k) * smoothstep(0., .15, k); }`,
      fragmentShader: `uniform vec3 uSunColor, uSky; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(uSunColor * .7 + uSky * .35, smoothstep(1., .1, d) * vA * .38);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    const o = new THREE.Points(new THREE.BufferGeometry(), m);
    o.frustumCulled = false; o.renderOrder = 5;
    return o;
  }
  #splash() {
    const pos = [], seed = [];
    for (const c of this.chunks.values()) for (const [x, y, z, nx, nz] of c.splashes) for (let k = 0; k < 17; k++) {
      const r = noise(x + k, z), s = noise(z, x + k * 3) - .5;
      pos.push(x + (nz ? s : 0), y, z + (nx ? s : 0)); seed.push(nx * r + s * .6, nz * r + s * .4, noise(k, x + z), noise(x * k, z));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
    this.mist.geometry.dispose(); this.mist.geometry = g; this.mist.visible = pos.length > 0;
  }
}
