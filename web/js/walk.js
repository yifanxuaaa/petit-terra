// Ground camera with collision on the terrain grid and the offset object grid.
import * as THREE from 'three';

function floorAt(t,x,z) {
  const u=Math.floor(x),v=Math.floor(z);
  if (!t.inside(u,v)) return null;
  const index=t.at(Math.floor(x-.5),Math.floor(z-.5));
  for (const i of t.owner.get(index) ?? []) {
    const a=x-i.x-.5, b=z-i.y-.5, [w,h]=i.size;
    if (a<0 || b<0 || a>=w || b>=h) continue;
    if (i.kind==='bridge' || i.kind==='ramp') {
      const along = i.turn%2 ? a/w : b/h;
      if (i.kind==='bridge') return i.base+.18+.5*Math.sin(along*Math.PI);
      const rise = [1-along,along,along,1-along][i.turn];
      return i.base-1+Math.min(1,rise*1.2);
    }
    if (!['flower','crop'].includes(i.kind)) return null;
  }
  if (t.landmarks.some(m=>x>=m.x+.5 && x<m.x+.5+m.width && z>=m.y+.5 && z<m.y+.5+m.height)) return null;
  if (t.isWater(u,v) || t.surface(x,z)<-.47) return null;
  return t.surface(x,z);
}

export class Walker {
  constructor(canvas,exit) {
    this.camera = new THREE.PerspectiveCamera(68,1,.045,650);
    this.keys = new Set();
    this.focus = new THREE.Vector3();
    addEventListener('keydown',e=>{
      if (!this.active || e.target.matches('input, select')) return;
      if (e.code==='Escape') exit();
      if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft'].includes(e.code)) {
        e.preventDefault(); this.keys.add(e.code);
      }
    });
    addEventListener('keyup',e=>this.keys.delete(e.code));
    addEventListener('blur',()=>this.keys.clear());
    canvas.addEventListener('pointerdown',e=>{
      if (!this.active) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    canvas.addEventListener('pointermove',e=>{
      const d=this.drag;
      if (!this.active || !d || e.pointerId!==d.id) return;
      this.yaw-=(e.clientX-d.x)*.005;
      this.pitch=THREE.MathUtils.clamp(this.pitch-(e.clientY-d.y)*.005,-1.3,1.3);
      d.x=e.clientX; d.y=e.clientY;
    });
    canvas.addEventListener('lostpointercapture',()=>{this.drag=null;});
    for (const button of document.querySelectorAll('[data-step]')) {
      button.onpointerdown=e=>{button.setPointerCapture(e.pointerId);this.keys.add(button.dataset.step);};
      button.onlostpointercapture=()=>this.keys.delete(button.dataset.step);
    }
  }
  enter(t,target,from) {
    const x=Math.floor(target.x), z=Math.floor(target.z);
    for(let r=0;r<=Math.max(t.W,t.H)+10;r++) {
      for(let a=-r;a<=r;a++) for(let b=-r;b<=r;b++) {
        if (Math.max(Math.abs(a),Math.abs(b))!==r) continue;
        const h=floorAt(t,x+a+.5,z+b+.5);
        if(h===null) continue;
        this.ground=h;
        this.camera.position.set(x+a+.5,h+1.36,z+b+.5);
        this.yaw=Math.atan2(from.x-target.x,from.z-target.z); this.pitch=-.09;
        this.active=true;this.step(t,0);
        return true;
      }
    }
    return false;
  }
  leave(){this.active=false;this.keys.clear();this.drag=null;}
  step(t,dt) {
    const p=this.camera.position, held=(...keys)=>Number(keys.some(key=>this.keys.has(key)));
    const forward=held('KeyW','ArrowUp')-held('KeyS','ArrowDown');
    const side=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft');
    const speed=(held('ShiftLeft')?6:3.1)*dt/Math.max(1,Math.hypot(forward,side));
    const c=Math.cos(this.yaw), s=Math.sin(this.yaw);
    // Small separate axis steps allow sliding along the side of a building.
    const n=Math.max(1,Math.ceil(speed/.12));
    for(let k=0;k<n;k++) {
      for(const [axis,d] of [['x',side*c-forward*s],['z',-forward*c-side*s]]) {
        const old=p[axis];
        p[axis]+=d*speed/n;
        const h=floorAt(t,p.x,p.z);
        if(h===null || Math.abs(h-this.ground)>.39) p[axis]=old;
        else this.ground=h;
      }
    }
    p.y+=(this.ground+1.36-p.y)*(1-Math.exp(-dt*15));
    this.camera.rotation.set(this.pitch,this.yaw,0,'YXZ');
    this.focus.set(p.x,this.ground,p.z);
  }
}
