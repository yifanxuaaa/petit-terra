// Local coordinates face +Z. Keep every facade centered on the planner's entrance.
import * as THREE from 'three';

const ivory='#fff1cd', oak='#945637', brass='#ffcb55', slate='#476471';
const cabins = ['forest','bamboo','boat','fluorite','orchard','peach','pine','plush','starbay','sunset','wave'];
const plaster = ['#ffdfab','#e7f1bc','#d4f0eb','#e1d5fc','#fff2d2','#ffd1bc','#fce1b9','#f8dbdf','#cedff3','#ffc695','#d8f3f0'];

function profile(points,depth,x,y,z) {
  const shape=new THREE.Shape(points.map(p=>new THREE.Vector2(...p)));
  return new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false}).translate(x,y,z-depth/2);
}

function dimensions(i) {
  const [w,d]=i.turn%2 ? [...i.size].reverse() : i.size;
  const style=Math.max(0,cabins.indexOf(i.catalogId?.split('-')[1]));
  const eave=i.kind==='shop'?2.84:i.kind==='gallery'?2.95:i.kind==='home'?2.4:2.06;
  const rise=i.kind==='shop'?1.66:i.kind==='home'?2.1:1.34+.24*(style%4);
  return {w,d,style,eave,rise,chimney:(w-.75)*.29};
}

export function chimneyTop(i) {
  const {chimney,eave,rise}=dimensions(i);
  return new THREE.Vector3(chimney,eave+rise+.31,-.8)
    .applyAxisAngle(new THREE.Vector3(0,1,0),-(i.turn??0)*Math.PI/2)
    .add(new THREE.Vector3(i.x+.5+i.size[0]/2,i.base,i.y+.5+i.size[1]/2));
}

export function cottage(i,panes,{join,stand,cube,ball,rod,roof}) {
  const {w,d,style,eave,rise,chimney}=dimensions(i);
  const shop=i.kind==='shop', museum=i.kind==='gallery', home=i.kind==='home';
  const wall=museum ? '#f6e4c8' : shop ? '#ffdf9e' : home ? '#fff0cd' : plaster[style];
  const shade='#'+new THREE.Color(roof).multiplyScalar(.68).getHexString();
  const body=w-.75, depth=d-1.55, front=depth/2-.27;
  const parts=[], glass=[];
  const add=(g,c)=>parts.push([g,c]);
  const box=(color,...args)=>add(cube(...args),color);
  function roundel(x,y,z,r,color) {
    add(new THREE.CylinderGeometry(r,r,.1,20).rotateX(Math.PI/2).translate(x,y,z),color);
  }
  function pitch(width,h,length,x,y,z,color,rows) {
    const half=width/2, a=Math.atan2(h,half), slope=Math.hypot(h,half);
    add(profile([[-half,0],[half,0],[0,h]],length,x,y,z),color);
    for (const side of [-1,1]) {
      for(let j=0;j<rows;j++) {
        const f=(j+.5)/rows;
        add(new THREE.BoxGeometry(slope/rows+.07,.12,length+.14)
          .rotateZ(-side*a).translate(x+side*f*half,y+(1-f)*h+.05,z),j%2?shade:roof);
      }
      add(new THREE.BoxGeometry(slope+.05,.13,.14).rotateZ(-side*a)
        .translate(x+side*half/2,y+h/2+.05,z+length/2+.11),ivory);
    }
    box(shade,.19,.15,length+.23,x,y+h,z);
  }
  function arch(r,z,c) {
    box(c,r*2,1.04,.09,0,.24,z);
    roundel(0,1.28,z,r,c);
  }
  function flowers(x,y,z) {
    box(oak,.78,.19,.29,x,y,z);
    for(let j=-1;j<=1;j++) {
      add(ball(.142,x+.23*j,y+.2,z,.8,0),'#689451');
      add(ball(.094,x+.23*j,y+.28,z+.04,1,1),j ? '#f67365' : brass);
    }
  }
  box('#c69b75',w-.36,.17,d-.25,0,0,0);
  box(wall,body,eave-.14,depth,0,.16,-.27);
  box('#bb8762',body+.07,.3,depth+.07,0,.16,-.27);
  box(ivory,body+.19,.16,depth+.16,0,eave-.14,-.27);
  for(let s of [-1,1]) {
    const x=s*body/2;
    for(let z of [front,-.27-depth/2]) box(oak,.13,eave-.32,.14,x,.23,z);
    box(ivory,.12,.99,1.06,x,.79,-.3);
    glass.push([cube(.15,.83,.91,x,.87,-.3),ivory]);
    box(ivory,.18,.84,.055,x,.87,-.3);
    box(ivory,.18,.055,.94,x,1.28,-.3);
    if(museum) continue;
    const u=x*.63, a=shop?1.42:.71;
    box(ivory,a+.16,.98,.14,u,.79,front+.04);
    glass.push([cube(a,.81,.06,u,.875,front+.11),ivory]);
    box(ivory,a,.05,.075,u,1.26,front+.13);
    box(ivory,.05,.83,.075,u,.86,front+.13);
    if(!shop) {
      for(let k of [-1,1]) box(shade,.116,.94,.09,u+k*.475,.81,front+.07);
      flowers(u,.58,front+.21);
    }
  }
  arch(.53,front+.06,ivory);
  arch(.435,front+.132,shop?slate:oak);
  roundel(0,1.32,front+.197,.202,brass);
  roundel(0,1.32,front+.21,.151,'#96dbda');
  add(ball(.064,.29,.81,front+.2,1,1),brass);
  for(let j=0;j<2;j++) box(ivory,museum?3.5-j*.32:1.55-j*.26,.08,.79-j*.31,0,.17+.08*j,front+.42-.16*j);
  if(museum) {
    for(let x of [-1.42,-.84,.84,1.42]) {
      add(rod(.117,.15,2.03,x,.32,front+.57,12),ivory);
      for(let y of [.32,2.21]) box('#e9be89',.36,.16,.36,x,y,front+.57);
    }
    box(ivory,3.76,.19,.97,0,2.37,front+.37);
    pitch(3.65,.65,.91,0,2.55,front+.29,wall,2);
    roundel(0,2.78,front+.81,.17,brass);
    for(let y of [2.92,3.21]) add(rod(1.72,1.72,.13,0,y,-.33,24),ivory);
    add(rod(1.6,1.6,.24,0,3,-.33,24),slate);
    add(new THREE.SphereGeometry(1.59,24,9,0,Math.PI*2,0,Math.PI/2).translate(0,3.31,-.33),roof);
    for(let j=0;j<6;j++) add(new THREE.TorusGeometry(1.59,.038,5,20,Math.PI)
      .rotateY(j*Math.PI/6).translate(0,3.31,-.33),brass);
    add(rod(.15,.27,.4,0,4.84,-.33),slate);
    add(ball(.18,0,5.31,-.33,1.25,1),brass);
  } else {
    pitch(w-.33,rise,depth+.38,0,eave,-.27,wall,shop?7:5);
    roundel(0,eave+.52,front+.23,.37,oak);
    glass.push([new THREE.CylinderGeometry(.277,.277,.08,16).rotateX(Math.PI/2)
      .translate(0,eave+.52,front+.26),ivory]);
    box(ivory,.054,.56,.06,0,eave+.24,front+.31);
    box(ivory,.56,.054,.06,0,eave+.49,front+.31);
    if(shop) {
      const stripe=body/13;
      for(let j=-6;j<=6;j++) {
        const color=j%2 ? ivory : roof;
        add(new THREE.BoxGeometry(stripe,.1,.92).rotateX(.39).translate(j*stripe,2.26,front+.44),color);
        add(ball(stripe*.5,j*stripe,2.05,front+.84,.7,1),color);
      }
      box(oak,2.39,.63,.19,0,2.5,front+.31);
      box('#396763',2.26,.51,.04,0,2.56,front+.42);
      for(let j=-1;j<=1;j++) {
        roundel(j*.53,2.81,front+.45,.17,j?brass:'#ff8471');
        add(ball(.08,j*.53+.07,3,front+.5,.58,0),'#a2d57c');
      }
      for(let x of [-2,2]) {
        box(oak,1.64,.48,.64,x,.19,front+.51);
        box('#e1a765',1.74,.14,.72,x,.61,front+.51);
        for(let j=-2;j<=2;j++) for(let z of [.35,.65])
          add(ball(.164,x+.298*j,.8,front+z,1,1),x<0?'#ed6244':brass);
      }
    } else {
      const cap=eave+rise+.12;
      box('#b46c53',.43,rise+.12,.44,chimney,eave,-.8);
      box(oak,.54,.16,.55,chimney,cap,-.8);
      box(slate,.29,.025,.29,chimney,cap+.16,-.8);
      for(let s of [-1,1]) box(ivory,.11,1.74,.11,s*.65,.2,front+.71);
      pitch(1.65,.42,.85,0,1.9,front+.44,oak,2);
      if(home || style%3===2) {
        const x=-body*.31;
        add(rod(.42,.52,.86,x,eave+.32,-.26,12),wall);
        add(rod(.04,.68,.83,x,eave+1.18,-.26,12),shade);
        add(ball(.1,x,eave+2.04,-.26,1,1),brass);
      }
    }
  }
  panes.push(stand(join(glass),i,i.base));
  return stand(join(parts),i,i.base);
}
