// Standalone construction guide. All sheets are derived from the embedded snapshot.
const {width:W,height:H,origin:[ox,oy],items,layers,roads,shopping,analysis} = data;
const $ = id => document.getElementById(id);
function add(parent,tag,text,cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
const pages = [], index = document.querySelector('nav');
let current = 0, lastGroup;
function page(group,title,note,draw,short=title) {
  if (group !== lastGroup) add(index,'b',group);
  lastGroup = group;
  const n = pages.length, button = add(index,'button',String(n+1).padStart(2,'0')+'   '+short);
  button.onclick = () => show(n);
  pages.push({group,title,note,draw,button});
}
function sheet(n,parent) {
  const {group,title,note,draw} = pages[n], el = add(parent,'article');
  el.dataset.sheet=n+1;
  const head = add(el,'div',null,'head');
  add(head,'div',data.name+'  /  '+group+'  ·  '+data.revision.slice(0,8),'tag');
  add(head,'span',(n+1)+' / '+pages.length,'mark');
  add(el,'h1',title); add(el,'p',note); draw(el);
}
function show(n) {
  if (!pages[n]) return;
  current = n;
  $('current').replaceChildren(); sheet(n,$('current'));
  pages.forEach(({button},i)=>button.setAttribute('aria-current',i===n));
  pages[n].button.scrollIntoView({block:'nearest',inline:'nearest'});
  $('prev').disabled = !n; $('next').disabled = n===pages.length-1;
  $('position').textContent = W+' × '+H+' tiles · '+data.planet;
}
function table(parent,head,rows) {
  const t = add(parent,'table'), header = add(t,'tr');
  head.forEach(s=>add(header,'th',s));
  for (const row of rows) {
    const tr = add(t,'tr');
    for (const cell of row) add(tr,'td',cell);
  }
}
function key(parent,legend) {
  const k = add(parent,'div',null,'key');
  for (const [label,c] of legend) add(k,'span',label).style.setProperty('--c',c);
}
const grass='#d4e5ba', coast='#f1d9ab', sea='#d1e8eb', water='#359dc2', lift='#32906c', old='#9bc598';
const ink='#214e48', built='#cc7052', grove='#528643', path='#855139';
const palette = ['#ae6044','#c38a38','#6556a3','#306696','#ae4f82','#446753'];
const styles = [...new Set(roads.map(r=>r[0]))];
const roadColor = id => palette[styles.indexOf(id)%palette.length];
const forest = /^(tree|shrub|flower|crop|greenery|flora)/;
function canvas(parent,w=1800,h=960) {
  const c = add(parent,'canvas'); c.width=w; c.height=h;
  return c.getContext('2d',{willReadFrequently:true});
}
function terrain(g,type,layer=layers.length-1) {
  const raised = type==='layer';
  for (let i=0;i<W*H;i++) {
    const h=+data.levels[i], z=+data.zones[i], wet=data.kinds[i]==='2' && h<=layer;
    if (type==='slice' && h<layer) continue;
    let color = z===0 ? sea : z!==2 ? coast : grass;
    if (h) color = raised && h>=layer && layer>0 ? lift :
      'hsl(100 33% '+(78-4*Math.min(h,layer))+'%)';
    if (wet) color = water;
    if (type==='roads' || type==='plot') color = wet ? '#b8dbe3' : z===2 ? '#edf1df' : color;
    g.fillStyle=color; g.fillRect(i%W,Math.floor(i/W),1.01,1.01);
  }
  g.fillStyle='#adac95';
  if (type==='slice' && layer>0) return;
  for (const m of data.marks) g.fillRect(m.x+.5,m.y+.5,m.width,m.height);
  if (type!=='layer' && type!=='slice') {
    for (const [id,x,y,n] of roads) {
      g.fillStyle = type==='roads' ? roadColor(id) : path;
      g.fillRect(x+.5,y+.5,n,1);
    }
    for (const [,id,x,y,w,h] of items) {
      g.fillStyle = type==='plot' ? '#c6cec0' : forest.test(id) ? grove : built;
      if (type!=='roads' || w>=2 || h>=2) g.fillRect(x+.5,y+.5,w,h);
    }
  }
}
function diagram(parent,type,layer,patch,labels=[]) {
  const g = patch ? canvas(parent,900,900) : canvas(parent);
  const [x,y,w,h] = patch || [0,0,W,H], {width,height}=g.canvas;
  const scale = Math.min((width-134)/w,(height-104)/h);
  const l=(width-scale*w)/2, t=(height-scale*h)/2;
  const X=a=>l+(a-x)*scale,Y=b=>t+(b-y)*scale;
  g.fillStyle='#f2f5ed';g.fillRect(0,0,width,height);
  g.save();g.beginPath();g.rect(l,t,w*scale,h*scale);g.clip();
  g.translate(X(0),Y(0));g.scale(scale,scale);
  terrain(g,type,layer);
  g.restore();
  g.textAlign='center';g.textBaseline='middle';g.font='600 20px system-ui';g.fillStyle=ink;
  g.strokeStyle=patch?'#1c4e4944':'#1c4e4966';g.lineWidth=1.5;
  for (let a=patch?x:ox+.5+Math.ceil(-ox/16)*16;a<x+w;a+=patch?1:16) {
    g.beginPath();g.moveTo(X(a),t);g.lineTo(X(a),Y(y+h));g.stroke();
    g.fillText(String(a-.5),X(a+(patch ? .5 : 0)),t-21);
  }
  for (let b=patch?y:oy+.5+Math.ceil(-oy/16)*16;b<y+h;b+=patch?1:16) {
    g.beginPath();g.moveTo(l,Y(b));g.lineTo(X(x+w),Y(b));g.stroke();
    g.fillText(String(b-.5),l-32,Y(b+(patch ? .5 : 0)));
  }
  g.strokeStyle=ink;g.strokeRect(l,t,w*scale,h*scale);
  if (!patch) {
    const readout=add(parent,'div','Point at the plan to read a tile.','controls');
    g.canvas.onpointermove=e=>{
      const box=g.canvas.getBoundingClientRect();
      const u=Math.floor(((e.clientX-box.left)*width/box.width-l)/scale);
      const v=Math.floor(((e.clientY-box.top)*height/box.height-t)/scale);
      if (u<0 || v<0 || u>=W || v>=H) return;
      const i=v*W+u, h=+data.levels[i];
      let tile=+data.zones[i]===0?'Sea':+data.zones[i]===1?'Shore':'Ground';
      if (data.kinds[i]==='2' && h<=(layer??10)) tile='Water';
      else if (h>=layer && layer>0) tile='Raise';
      readout.textContent='X '+u+'   ·   Y '+v+'   ·   '+tile+'   ·   Final layer '+(h+1);
    };
  }
  g.fillText(w+' × '+h+' tiles     ·     N ↑',width/2,Y(y+h)+26);
  if (type==='layer') {
    for (const [a,b,direction] of data.falls) {
      if (+data.levels[b*W+a]!==layer) continue;
      const angle={N:0,E:Math.PI/2,S:Math.PI,W:-Math.PI/2}[direction];
      g.save();g.translate(X(a+.5),Y(b+.5));g.rotate(angle);
      const m=Math.min(7,scale*.48);
      g.beginPath();g.moveTo(0,-m);g.lineTo(m,m);g.lineTo(-m,m);g.closePath();g.fillStyle='#123f7e';g.fill();g.restore();
    }
  }
  if (type==='plot') for (const [number,,a,b,u,v,,turn] of labels) {
    const px=X(a+.5),py=Y(b+.5);
    g.save();g.beginPath();g.rect(l,t,w*scale,h*scale);g.clip();
    g.fillStyle='#f5b474aa';g.strokeStyle=built;g.lineWidth=2;
    g.fillRect(px,py,u*scale,v*scale);g.strokeRect(px,py,u*scale,v*scale);g.restore();
    g.fillStyle=ink;g.font='bold 18px system-ui';
    g.fillText(String(number),px+Math.min(u/2,.5)*scale,py+Math.min(v/2,.5)*scale);
  }
}
function explode(parent) {
  const g=canvas(parent,1600,840);
  const slices=layers.map((_,h)=>{
    const c=document.createElement('canvas'); c.width=W*5;c.height=H*5;
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.scale(5,5);
    terrain(ctx,'slice',h);

    for(const [,x,y,n,k] of roads) if(k===h+1) {ctx.fillStyle=path;ctx.fillRect(x+.5,y+.5,n,1);}
    for(const [,id,x,y,w,d,k] of items) if(k===h+1) {ctx.fillStyle=forest.test(id)?grove:built;ctx.fillRect(x+.5,y+.5,w,d);}
    return c;
  });
  const controls=add(parent,'div',null,'row controls');
  function input(label,min,max,value) {
    const el=add(add(controls,'label',label),'input');
    Object.assign(el,{type:'range',min,max,value});el.oninput=paint;return el;
  }
  const angle=input('Rotate',-180,180,32), gap=input('Spread',0,32,15);
  const only=add(add(controls,'label','Isolate'),'select');only.add(new Option('All layers',''));
  layers.forEach(l=>only.add(new Option('Layer '+l.number,l.number)));only.onchange=paint;
  function paint() {
    const a=angle.value*Math.PI/180,c=Math.cos(a),s=Math.sin(a),step=1+Number(gap.value);
    const rise=only.value?0:step*(slices.length-1);
    const k=Math.min(1470/(Math.abs(c)*W+Math.abs(s)*H),764/(.54*(Math.abs(s)*W+Math.abs(c)*H)+rise));
    g.fillStyle='#e6f0ed';g.fillRect(0,0,1600,840);
    slices.forEach((img,h)=>{
      if (only.value && h+1!==+only.value) return;
      g.save();g.translate(800,420+k*(only.value?0:rise/2-h*step));
      g.transform(c*k,.54*s*k,-s*k,.54*c*k,0,0);
      g.shadowColor='#243f3c59';g.shadowOffsetY=5;g.shadowBlur=10;
      g.drawImage(img,-W/2,-H/2,W,H);g.restore();
    });
  }
  paint();
}
const buildingNote = (analysis.buildings-analysis.disconnected.length)+' of '+analysis.buildings+
  ' entrances connected · '+analysis.requirements.neighbors+'/10 neighbor sites · Peak load '+analysis.peakLoad+' / 10,000';
page('Overview','Island plan',W+' × '+H+' tiles · '+items.length+' objects · '+buildingNote,el=>{
  if(data.issues.length) add(el,'p','Check before building — '+data.issues.slice(0,3).join(' · '),'warn');
  diagram(el,'overview');key(el,[['Grass',grass],['Shore',coast],['Water',water],['Planting',grove],['Structures and objects',built],['Paving',path],['Landmarks','#adac95']]);
});
page('Overview','Exploded layers','Separate or isolate the levels to see how the upper terraces rest on the ground.',explode);
for (const {number,tiles,water:wet} of layers) {
  const count = data.falls.filter(([x,y])=>+data.levels[y*W+x]===number-1).length;
  page('Terrain','Layer '+number+' / '+layers.length,
    (number===1?'Start on the existing ground.':'Raise '+tiles+' tiles one level above the previous sheet.')+
    ' Shape '+wet+' water tiles · '+count+' waterfall faces. For exact eastward runs, see terrain.csv. Grid spacing is 16 tiles.',el=>{
      diagram(el,'layer',number-1);
      key(el,[[number===1?'Base':'Raise to this level',number===1?grass:lift],['Previous levels',old],['Water so far',water],['Fall direction','#123f7e'],['Fixed structures','#adac95']]);
    },'Layer '+number);
}
page('Surfaces','Roads and plots','Each run starts at its leftmost object coordinate. Add ½ tile to both coordinates to align it with the terrain grid.',el=>{
  diagram(el,'roads');key(el,styles.map(id=>[id,roadColor(id)]));
});
function batches(rows,count,fn) {
  for(let j=0;j<rows.length;j+=count)fn(rows.slice(j,j+count),j/count+1);
}
batches(roads,19,(rows,i)=>page('Surfaces','Road runs · '+i,'Lay each run east from X, Y. Length includes the first tile.',el=>
  table(el,['Surface','X','Y','Length','Layer'],rows)));
const regions=new Map();
for(const row of items){
  const x=ox+16*Math.floor((row[2]-ox)/16),y=oy+16*Math.floor((row[3]-oy)/16);
  const id=x+','+y;
  if(!regions.has(id))regions.set(id,{x,y,rows:[]});
  regions.get(id).rows.push(row);
}
for(const {x,y,rows} of regions.values())batches(rows,16,(part,i)=>{
  page('Placement','Region '+String.fromCharCode(65+(y-oy)/16)+(1+(x-ox)/16)+' · '+x+', '+y+' · '+i,
    'Use the top-left object coordinate and clockwise turn from the catalog pose. Footprints may extend into the next region.',el=>{
      const group=add(el,'div',null,'split');
      diagram(group,'plot',0,[x+.5,y+.5,16,16],part);
      table(group,['#','Object','X, Y','W × D','L','Turn'],part.map(([n,id,a,b,w,d,h,turn,color,span])=>
        [n,[id,color,span?'span '+span:''].filter(Boolean).join(' · '),a+', '+b,w+' × '+d,h,turn+'°']));
    },x+', '+y+' / '+i);
});
const corners = Object.entries(data.corners || {}).map(([key, bits])=>{
  const [target,i] = key.split(':');
  return [target==='road'?'Round pavement':'Square bank',i%W,Math.floor(i/W),
    ['NW','NE','SE','SW'].filter((_,j)=>bits & (1<<j)).join(', ')];
});
batches(corners,18,(rows,i)=>page('Finishing','Corner refinements · '+i,
  'Use the terrain grid for banks and the object grid for paving.',el=>table(el,['Action','X','Y','Corners'],rows)));
batches(shopping,18,(rows,i)=>page('Inventory','Shopping list · '+i,
  'Count one per object and one per surface tile. Crop plots marked path-farmland-crop are automatic. Quantities describe this design, before inventory deductions.',el=>
    table(el,['Category','Catalog ID','Color','Span','Quantity'],rows)));
$('single').onclick=()=>{document.body.classList.add('single');window.print();};
$('print').onclick=()=>{document.body.classList.remove('single');window.print();};
addEventListener('beforeprint',()=>{
  if (document.body.classList.contains('single')) return;
  $('sheets').replaceChildren();
  pages.forEach((_,n)=>sheet(n,$('sheets')));
});
addEventListener('afterprint',()=>{
  $('sheets').replaceChildren();
  document.body.classList.remove('single');
});
$('prev').onclick=()=>show(current-1);$('next').onclick=()=>show(current+1);
if(location.protocol==='file:') $('zip').hidden=$('back').hidden=true;
else {
  $('zip').href='/package/'+encodeURIComponent(data.name)+'?revision='+data.revision;
  $('back').href='/?map='+encodeURIComponent(data.name);
}
document.title=data.name+' · Construction guide';
show(0);
