// Exercise scene construction without a GPU or npm installation (Node 22.15+).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({
  resolve(id, context, next) {
    if (id==='three') return {url:new URL('../web/vendor/three.module.js',import.meta.url).href,shortCircuit:true};
    return next(id,context);
  }
});
const {Scene} = await import('three');
const {Planet} = await import('../web/js/scene.js');
const {Sky} = await import('../web/js/sky.js');
const {Terrain} = await import('../web/js/terrain.js');
const {shared} = await import('../web/js/materials.js');
const scene=new Scene(), planet=new Planet(scene), sky=new Sky(scene);
const size=24, count=size*size;
const levels=Array(count).fill(0);
for(let i=3;i<14;i++) levels[3*size+i]=2;
const items=['tree','fruit','pine','bush','hedge','flower','tree'].map((kind,j)=>({
  kind, x:2+j*3, y:10, base:0, turn:0, size:[1,1], color:j===6?'pink':undefined
}));
const {catalogGeometry}=await import('../web/js/things.js');
for(const model of ['tree','pine','flower','bench','lamp','home','house','gallery','shop','generic','bridge','ramp']) {
  const geo=catalogGeometry({model,size:[4,5],id:'building-peach-cabin'});
  assert.ok(geo.attributes.position.count>0);
  for(const a of Object.values(geo.attributes)) assert.ok(a.array.every(Number.isFinite));
  geo.dispose();
}
for(let turn=0;turn<4;turn++) {
  items.push({kind:'house',catalogId:'building-pine-cabin',base:0,turn,x:turn*5,y:16,size:turn%2?[5,4]:[4,5]});
}
const input={width:size,height:size,items,landmarks:[],chunkOrigin:[-15,-23],
  zones:'2'.repeat(count),kind:levels.map(v=>+!!v).join(''),level:levels.join(''),road:'0'.repeat(count)};
const saved=JSON.stringify(input);
const checkGeometry=()=>{
  let total=0;
  planet.root.traverse(o=>{
    if(!o.geometry) return;
    const g=o.geometry;
    for(const a of Object.values(g.attributes)){
      assert.equal(a.count,g.attributes.position.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    if(g.index) assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    total+=g.attributes.position.count;
  });
  assert.ok(total>1000);
};
const terrain=new Terrain(input);
planet.show(terrain);
const trees=planet.things;
const crown=trees.group.children.find(o=>o.userData.species==='tree');
trees.detail(30,false);
checkGeometry();
const near=crown.geometry;
const colors=new Set();
for(const i of [0,1,2,3]) {
  shared.uSeason.value=i;
  trees.season(i);
  colors.add(crown.instanceColor.array.join(','));
  assert.equal(trees.petals.visible,i===0);
  assert.equal(trees.blossoms.visible,i===0);
}
assert.equal(colors.size,4);
shared.uSeason.value=0;
trees.detail(250,false);
checkGeometry();
assert.ok(crown.geometry.index.count<near.index.count);
assert.ok(!trees.petals.visible);
trees.detail(28,true);
assert.equal(crown.geometry,near);
assert.ok(!trees.petals.visible);
assert.ok(!trees.air.visible);
trees.detail(28,false);
assert.ok(trees.air.visible);
assert.ok(planet.tex.uShore.value.image.data.some(v=>v>0));
assert.ok(trees.petals.visible);
sky.setHour(11);
sky.follow(scene.position,20,true);
assert.ok(scene.fog.near>260);
assert.equal(planet.show(terrain),0);
assert.equal(JSON.stringify(input),saved);
console.log('Seasonal geometry, focus distance, reduced motion, map integrity and chunk reuse passed.');
