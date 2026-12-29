// Original botanical meshes. One reusable trunk and crown per species, shaded per instance.
import * as THREE from 'three';
import { Mesh, noise } from './mesh.js';
import { shared } from './materials.js';

const tau=Math.PI*2, bark='#855439';
const seed=(a,b)=>noise(a+4.3,b+7.6);
const oval=(x,y,z,w,h,d,detail=0)=>new THREE.IcosahedronGeometry(1,detail).scale(w,h,d).translate(x,y,z);

function twig(a,b,r,end,color=bark) {
  const start=new THREE.Vector3(...a), delta=new THREE.Vector3(...b).sub(start);
  const mid=start.addScaledVector(delta,.5);
  const tube=new THREE.CylinderGeometry(end,r,delta.length(),7);
  tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize()));
  return [tube.translate(mid.x,mid.y,mid.z),color];
}

function trunk() {
  const fork=[-.075,.83,.04], wood=[twig([0,-.07,0],fork,.229,.146),twig(fork,[.09,1.9,-.09],.15,.088)];
  for(let j=0;j<5;j++){
    const a=j*tau/5, dx=Math.cos(a),dz=Math.sin(a);
    wood.push(twig([-.035,.4,0],[dx*.36,.009,dz*.36],.12,.044));
    const joint=[dx*.45,1.23+seed(j,9)*.32,dz*.45];
    wood.push(twig(fork,joint,.105,.071,'#976344'),twig(joint,[dx*.61,1.82,dz*.61],.077,.025));
  }
  return wood;
}

// Each overlapping leaf has a curled tip and a brighter ridge facing the sky.
// The gray vertex gradients multiply a season- and location-dependent tint.
function crown(m,x,y,z,r,h,rows,columns,phase,conifer=false) {
  const v=(a,level,out,tone,up)=>{
    const dx=Math.cos(a),dz=Math.sin(a);
    return m.v(x+dx*r*out,y+h*level,z+dz*r*out,dx*.79,up,dz*.79,[tone*1.03,tone,tone*.95]);
  };
  const profile=t=>conifer ? Math.pow(1-t,.68) : Math.sqrt(Math.max(0,1-(1.46*t-.46)**2));
  const base=v(0,-.075,0,.53,-1);
  let last;
  for(let j=0;j<=rows;j++){
    const t=j/rows;
    const ring=Array.from({length:columns},(_,k)=>v(phase+k*tau/columns,t,profile(t)*.97,.54+.46*t,t+.1));
    ring.forEach((p,k)=>{
      const q=(k+1)%columns;
      if(last) m.quad(last[k],last[q],ring[q],p);
      else m.tri(base,ring[q],p);
    });
    last=ring;
  }
  for(let j=0;j<rows;j++){
    const t=j/rows, count=Math.max(4,Math.round(columns*profile(t)));
    for(let k=0;k<count;k++){
      const a=phase+(k+j*.46)*tau/count, step=tau/count;
      const b=seed(k+phase, j), shade=(.71+.52*t)*(.88+.27*b);
      const start=t-(.04+.23*b)/rows, radius=profile(t)*(1.05+.07*b);
      const tip=v(a,start-.14/rows,radius*.96,shade*.8,.19);
      const left=v(a-step*.47,start+.23/rows,radius*1.015,shade*.87,.39);
      const right=v(a+step*.47,start+.23/rows,radius*1.015,shade*.92,.39);
      const mid=v(a,t+.43/rows,radius*1.13,shade*1.18,.82);
      const upper=Math.min(1,t+1.22/rows);
      const stem=v(a,upper,profile(upper)*.97,shade*1.17,1.32);
      const l=v(a-step*.6,t+.76/rows,profile(t+.57/rows)*1.05,shade,.68);
      const rr=v(a+step*.6,t+.76/rows,profile(t+.57/rows)*1.05,shade,.68);
      const loop=[tip,left,l,stem,rr,right];
      loop.forEach((p,i)=>m.tri(mid,p,loop[(i+1)%6]));
    }
  }
}

function petals(parts,x,y,z,r,tone) {
  for(let j=0;j<5;j++) {
    const a=tau*j/5;
    parts.push([oval(x+Math.cos(a)*r,y,z+Math.sin(a)*r,r*.86,r*.47,r*.83),tone]);
  }
  parts.push([oval(x,y+r*.27,z,.57*r,.53*r,.57*r),'#ffc558']);
}

function plant(kind) {
  const blossoms=[];
  const m=new Mesh(),own=kind==='bush'||kind==='hedge' ? [] : trunk();
  if(kind==='pine'){
    for(let k=0;k<4;k++) crown(m,0,.64+k*.58,0,.88-.147*k,1.31-k*.07,3,14-k*2,.6*k,true);
  }else if(kind==='bush'||kind==='hedge'){
    const hedge=kind==='hedge';
    if(hedge) own.push([new THREE.BoxGeometry(.96,.49,.67).translate(0,.25,0),'#487741']);
    for(let i=0;i<3;i++) {
      const x=(i-1)*.25, z=i===1?-.1:.07;
      crown(m,x,hedge? .3:.08,z,.275,i===1? .68:.53,3,8,i*2);
      if(!hedge) petals(own,x,.61+(i===1? .13:0),z+.095,.047,i===0?'#fff2e1':'#ffabd0');
    }
  }else {
    for(let j=0;j<5;j++) {
      const a=tau*j/5, r=.585+.058*Math.cos(a);
      crown(m,r*Math.cos(a),1.31+.16*seed(j,22),r*Math.sin(a),.58,1.09,4,11,a);
    }
    for(let j=0;j<3;j++) {
      const a=j*tau/3+.4;
      crown(m,.35*Math.cos(a),1.99+.12*j,.35*Math.sin(a),.65,1.09,4,11,a);
    }
    crown(m,.02,2.53,-.09,.54,.94,4,10,1.3);
    if(kind==='fruit') for(let j=0;j<8;j++) {
      const a=j*tau/8+.14, d=j%2?1.217:1.009,x=Math.cos(a)*d,z=Math.sin(a)*d,y=(j%2?1.72:2.34)+seed(j,23)*.24;
      own.push([oval(x,y,z,.165,.176,.165,1),j%3?'#fa5040':'#ff9841'],
        twig([x,y+.14,z],[x+.025,y+.245,z],.017,.012),[oval(x+.053,y+.198,z,.081,.03,.046),'#779631']);
    }
    if(kind==='cherry') for(let j=0;j<39;j++){
      const a=j*2.4,y=1.51+seed(j,39)*1.82,d=y<2.19?1.18:y<2.94? .98:.55;
      petals(blossoms,d*Math.cos(a),y,d*Math.sin(a),.07,j%2?'#ffe4e7':'#ffb1c7');
    }
  }
  return {own,blossoms,tint:[[m.geometry(),null]]};
}

export const plants=Object.fromEntries(['tree','cherry','pine','fruit','bush','hedge'].map(k=>[k,plant(k)]));
// At island scale, reuse the lobes without the individual leaf faces.
export function distantCrown(kind) {
  const m=new Mesh();
  const shell=(x,y,z,r,h,taper=false)=>{
    const N=9;
    const base=m.v(x,y-.05,z,0,-1,0,[.49,.49,.49]);
    let prev;
    for(let j=0;j<=3;j++){
      const t=j/3, width=r*(taper ? 1-t : Math.sqrt(Math.max(0,1-(1.5*t-.5)**2)));
      const ring=Array.from({length:N},(_,k)=>{
        const a=k*tau/N, dx=Math.cos(a),dz=Math.sin(a), c=.64+.52*t;
        return m.v(x+dx*width,y+t*h,z+dz*width,dx,.5+t,dz,[c,c,c]);
      });
      ring.forEach((p,k)=>{
        const q=(k+1)%N;
        if(prev) m.quad(prev[k],prev[q],ring[q],p);
        else m.tri(base,ring[q],p);
      });
      prev=ring;
    }
  };
  if(kind==='pine') for(let j=0;j<4;j++) shell(0,.6+j*.58,0,.95-.155*j,1.36-j*.07,true);
  else if(kind==='bush'||kind==='hedge') shell(0,.05,0,.51,kind==='bush'? .68:.9);
  else {
    for(let j=0;j<5;j++) shell(.57*Math.cos(j*tau/5),1.29,.57*Math.sin(j*tau/5),.68,1.49);
    shell(0,2.02,0,1.01,1.43);
  }
  return m.geometry();
}

const palettes=[
  ['#76b245','#66aa51','#90bf4a','#4da274'],
  ['#46a560','#54a338','#79b13a','#369865'],
  ['#d77438','#e8af48','#ba5231','#dd9240'],
  ['#83aba6','#709c9c','#b7d2c7','#9cbfc0']
];
const pine=['#3c8762','#31795f','#638147','#598983'];
export function tint(kind,item,r,season) {
  if(kind==='pine') return pine[season];
  if(kind==='cherry') return ['#f69fbc','#80ba51','#e98a50','#e8dce6'][season];
  if(kind!=='fruit' && item.color && item.color!=='green') return null;
  return palettes[season][Math.floor(r*4)];
}

const scatter=new THREE.ShaderMaterial({
  uniforms:{...shared,uPixels:{value:1}},transparent:true,depthWrite:false,
  vertexShader:`uniform float uTime,uBend,uPixels;
    uniform vec2 uFocus;
    attribute vec3 seed;
    varying float fade,rotation;
    void main(){
      float a=seed.x*6.283+uTime*(.9+seed.y);
      float f=fract(seed.z+uTime*(.117+.064*seed.y));
      vec3 p=position;
      p.y+=(1.-f)*2.75+.12*sin(a);
      p.xz+=vec2(.5*sin(a)+f*1.5,.37*cos(a*.71));
      vec2 d=p.xz-uFocus;
      p.y-=dot(d,d)*uBend;
      vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(uPixels*.111/max(.1,gl_Position.w),1.,18.);
      fade=smoothstep(.0,.14,f)*(1.-smoothstep(.81,1.,f));
      rotation=a;
    }`,
  fragmentShader:`uniform float uNight;
    varying float fade,rotation;
    void main(){
      vec2 uv=gl_PointCoord-.5;
      float s=sin(rotation),c=cos(rotation);
      vec2 p=mat2(c,-s,s,c)*uv;
      p.x*=1.4+.75*abs(sin(rotation*1.18));
      float a=1.-smoothstep(.31,.5,length(p));
      gl_FragColor=vec4(vec3(1.,.55,.67)*(1.-.81*uNight),fade*a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});

export function fallingPetals(trees) {
  const g=new THREE.BufferGeometry(),p=[],v=[];
  for(const i of trees) for(let j=0;j<19;j++) {
    const a=j*2.4,b=seed(i.x+j,i.y),r=.58+.51*b;
    p.push(i.x+.5+i.size[0]/2+r*Math.cos(a),i.base+.1,i.y+.5+i.size[1]/2+r*Math.sin(a));
    v.push(b,seed(j+i.x,i.y+j),seed(j,i.x*i.y));
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('seed',new THREE.Float32BufferAttribute(v,3));
  const obj=new THREE.Points(g,scatter);
  obj.renderOrder=6;
  obj.frustumCulled=false;
  obj.onBeforeRender=(renderer,scene,camera)=>{
    scatter.uniforms.uPixels.value=renderer.domElement.height*camera.projectionMatrix.elements[5]*.5;
  };
  return obj;
}
