import * as THREE from 'three';
import { catalogGeometry } from './things.js';

const cache=new Map();
let renderer;
const scene=new THREE.Scene(), camera=new THREE.OrthographicCamera(-1,1,1,-1,.01,60);
const sun=new THREE.DirectionalLight(0xfff1d2,2.3);
sun.position.set(-3,6,4);
scene.add(sun,new THREE.HemisphereLight(0xfff9e3,0xffebd0,1.86));
const paint=new THREE.MeshLambertMaterial({vertexColors:true});

// One tiny canvas, painted on demand for visible cards only. No live map is modified.
function thumbnail(item) {
  const key=['generic','house','flower'].includes(item.model) ? item.id : item.model+item.size;
  if(cache.has(key)) return cache.get(key);
  if(renderer===false) return '';
  if(!renderer) {
    const canvas=document.createElement('canvas');
    const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
    if(!context) { renderer=false; return ''; }
    renderer=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
    renderer.setSize(136,136);
  }
  const geo=catalogGeometry(item);
  geo.center();
  geo.computeBoundingSphere();
  const model=new THREE.Mesh(geo,paint);
  scene.add(model);
  camera.position.set(-6,6,10);
  camera.lookAt(0,0,0);
  camera.zoom=1/Math.max(.2,geo.boundingSphere.radius);
  camera.updateProjectionMatrix();
  renderer.render(scene,camera);
  const src=renderer.domElement.toDataURL();
  scene.remove(model);
  geo.dispose();
  cache.set(key,src);
  return src;
}

const groups={
  All:[], Homes:['building','facility'], Garden:['greenery','flora','crop','tree'],
  Streets:['bridge','ramp','outdoor'], Furniture:['furniture','fixture','utility'], Decor:['decoration','other']
};
const featured=[
  'furniture-park-bench','decoration-laneway-streetlamp','flower-daisy','tree-mango',
  'decoration-floradise-wishing-fountain','building-myhouse','facility-shop','facility-pavilion',
  'decoration-darkwood-fence','building-forest-cabin','tree-fir','bridge-light-wood',
  'ramp-light-stair','decoration-hedge-fence','tree-apple','shrub','crop-carrot'
];
const rank=new Map(featured.map((id,j)=>[id,j]));
const priority=i=>rank.get(i.id) ?? featured.length;
const name=i=>({'facility-pavilion':'Museum','building-myhouse':'My house','facility-shop':'Market'}[i.id] ??
  i.id.replace(/^(building|furniture|decoration|flower|tree|crop)-/,'').replaceAll('-',' '));

let observer;
export function shelf(search,box) {
  const strip=document.getElementById('strip'), tabs=document.getElementById('categories');
  let group='All';
  tabs.replaceChildren(...Object.keys(groups).map(label=>{
    const button=document.createElement('button');
    button.textContent=label;
    button.setAttribute('aria-pressed',label===group);
    button.onclick=()=>{
      group=label;
      for(const b of tabs.children) b.setAttribute('aria-pressed',b===button);
      search.oninput();
    };
    return button;
  }));
  return {
    filter(items) {
      return items.filter(i=>group==='All'||groups[group].includes(i.category))
        .sort((a,b)=>priority(a)-priority(b));
    },
    fill(items) {
      strip.onwheel=e=>{
        if(e.deltaY && !e.deltaX && !e.ctrlKey) { strip.scrollLeft+=e.deltaY; e.preventDefault(); }
      };
      observer?.disconnect();
      observer=new IntersectionObserver(entries=>{
        for(const {target,isIntersecting} of entries) if(isIntersecting) {
          observer.unobserve(target);
          const item=items[+target.dataset.index], src=thumbnail(item);
          if(src) {
            const img=new Image();
            img.alt='';
            img.src=src;
            target.firstChild.replaceWith(img);
          }
        }
      },{root:strip,rootMargin:'80px'});
      strip.replaceChildren(...items.map((i,j)=>{
        const b=document.createElement('button'), text=document.createElement('span');
        b.dataset.index=j;
        b.title=name(i)+' · '+i.size.join(' × ')+' · '+i.load+' load';
        text.textContent=name(i);
        const fallback=document.createElement('strong');
        fallback.textContent=i.size.join('×');
        b.append(fallback,text);
        b.onclick=()=>{box.value=i.id;box.onchange();};
        observer.observe(b);
        return b;
      }));
      if(!items.length) strip.textContent='No matching items';
      strip.scrollLeft=0;
    },
    select() {
      strip.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      const selected=strip.children[box.selectedIndex];
      if(!selected) return;
      selected.setAttribute('aria-pressed','true');
      selected.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  };
}
