import { newIsland, checklist } from './island.js';
import { $, toolbar, configure } from './tools.js';
import { bounds, stroke, mask, heatmap, section } from './brush.js';

const book = 'petit-terra:blueprints:1';
const brush = ['Land','Water','Erase','Road'];

export class Studio {
  constructor(view) {
    this.view = view;
    this.generator = 'settlement';
    this.seed = 1;
    this.choices = new Map();
    this.catalog = [];
    this.index = 0;
    this.library = [];
    try { this.library = JSON.parse(localStorage.getItem(book) || '[]'); } catch {}
    fetch('/api/catalog').then(r => r.json()).then(items => {
      this.catalog = items;
      if (['Objects','Road'].includes(this.tool)) configure(this);
    }).catch(() => this.notice('Could not load the object catalog.'));
    toolbar(id => this.choose(id));
    this.choose('Pan');
    for (const [id, card] of [['stack','layers'],['display','options'],['progress','goals']]) {
      $(id).onclick = () => {
        if (id !== 'display' && !this.raw) return;
        const open = $(card).hidden;
        this.closePanels();
        if (open && innerWidth <= 560) this.choose('Pan');
        $(card).hidden = !open;
        $(id).setAttribute('aria-expanded', open);
      };
      $(card).querySelector('.close').onclick = () => this.closePanels();
    }
    $('settings').querySelector('.close').onclick = () => this.choose('Pan');
    $('fold').onclick = () => this.fold(!$('settings').classList.contains('folded'));
    $('ceiling').onchange = () => this.draw();
    $('heat').onchange = () => { if ($('heat').checked) view.setView(true); this.overlay(); };
    newIsland(this);
    $('photo').onclick=()=>this.photograph(true);
    $('exitPhoto').onclick=()=>this.photograph(false);
    for (const id of ['undo','redo']) $(id).onclick = () => this.request(id);
    $('cancel').onclick = () => this.discard();
    $('apply').onclick = () => this.request('apply', {ops:this.pending});
    $('variant').onclick = () => {
      const seed = this.nextSeed;
      this.nextSeed = (seed+1)%2147483648;
      this.request('preview', {ops:[{...this.pending[0],seed}]});
    };
    $('choices').onchange = () => {
      const seed = +$('choices').value;
      this.request('preview', {ops:[{...this.pending[0],seed}]});
    };
    for (const c of [$('view2d'), $('view3d')]) this.bind(c);
    addEventListener('keydown', e => {
      if ($('newIsland').open) return;
      const photoKey=e.code==='KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat;
      if(this.photo) {
        if(photoKey || e.key==='Escape') this.photograph(false);
        return;
      }
      if(photoKey && !e.target.matches('input,select,textarea')) return this.photograph(true);
      if (e.key === 'Escape') {
        if (this.drag) this.resetPointer();
        else if (this.pending) this.discard();
        else { this.choose('Pan'); this.closePanels(); }
      }
      if (e.target.matches('input, select, textarea')) return;
      if (e.code === 'KeyG' && !e.repeat && !e.ctrlKey && !e.metaKey) $('grid').click();
      if (e.code === 'Space' && this.tool !== 'Pan') { this.pan = true; e.preventDefault(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click();
      }
    });
    addEventListener('keyup', e => { if (e.code === 'Space') this.pan = false; });
    addEventListener('blur', () => { this.pan = false; this.resetPointer(); });
  }

  get occupied() { return !!(this.busy || this.drag || this.pending || this.loading); }

  notice(message) {
    this.view.say(message);
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.view.say(''), 5000);
  }

  photograph(on) {
    if(on) {
      if(!this.raw || this.occupied) return this.notice('Finish your edit before taking a photo.');
      this.restoreGrid=$('grid').checked;
      this.choose('Pan');
      this.closePanels();
    }
    this.photo=on;
    document.body.classList.toggle('photo',on);
    $('photoBar').hidden=!on;
    if($('grid').checked!==(!on && this.restoreGrid)) $('grid').click();
  }

  closePanels() {
    for (const id of ['layers','options','goals']) $(id).hidden = true;
    for (const id of ['stack','display','progress']) $(id).setAttribute('aria-expanded', false);
  }

  fold(folded) {
    $('settings').classList.toggle('folded',folded);
    $('fold').textContent = folded ? '+' : '−';
    $('fold').setAttribute('aria-expanded',!folded);
  }

  choose(tool) {
    if (tool !== 'Pan' && !this.raw) return this.notice('Create an island with + first.');
    if (this.occupied && tool !== 'Pan') return;
    this.fold(false);
    this.tool = tool;
    this.pasting = false;
    this.resetPointer();
    document.body.classList.toggle('editing', tool !== 'Pan');
    for (const b of $('tools').children) b.setAttribute('aria-pressed', b.textContent === tool);
    if (innerWidth <= 560) this.closePanels();
    configure(this);
  }

  accept(data) {
    if (this.raw?.name !== data.name || this.raw?.maxLayer !== data.maxLayer) {
      this.rect = null;
      $('ceiling').replaceChildren(...Array.from({length:data.maxLayer}, (_,i) =>
        new Option(i ? data.maxLayer-i : 'All', data.maxLayer-i)));
      this.choose('Pan');
    }
    const modeChanged = this.raw?.arbor !== data.arbor;
    this.raw = data;
    if (modeChanged) configure(this);
    $('guide').href = '/guide/'+encodeURIComponent(data.name)+'?revision='+data.revision;
    this.pending = this.preview = null;
    this.draw();
  }

  buttons() {
    const blocked = this.occupied;
    $('review').hidden = !this.pending;
    $('inventory').hidden=this.tool!=='Objects' || !!this.pending;
    $('inventory').inert=blocked;
    for (const id of ['maps','create','locks','tools','fields','guide','profile']) $(id).inert = blocked;
    for (const id of ['apply','variant','cancel','choices']) $(id).disabled = !!this.busy;
    $('undo').disabled = blocked || !this.raw?.undo;
    $('redo').disabled = blocked || !this.raw?.redo;
    $('state').textContent = this.busy ? 'Working…' : this.pending ? 'Preview' :
      this.raw && +$('ceiling').value < this.raw.maxLayer ? 'Section · read only' : '';
  }

  draw() {
    const data = this.preview || this.raw;
    if (!data) return;
    this.view.render(section(data, +$('ceiling').value));
    checklist(data);
    const a = data.analysis, locks = data.lockedLayers;
    $('report').innerText = (a.buildings-a.disconnected.length)+' / '+a.buildings+' entrances on main path\n'+
      a.networks+' road network'+(a.networks===1 ? '' : 's')+' · '+a.roadCells+' tiles\nPeak load '+a.peakLoad+' / 10,000';
    $('locks').replaceChildren(...Array.from({length:data.maxLayer}, (_,i) => {
      const el = document.createElement('button'), layer = i+1, locked = locks.includes(layer);
      el.textContent = layer; el.setAttribute('aria-pressed',locked);
      el.title = (locked ? 'Unlock' : 'Lock')+' layer '+layer;
      el.onclick = () => this.request('lock',{layers:locked ? locks.filter(l=>l!==layer) : [...locks,layer]});
      return el;
    }));
    this.buttons(); this.overlay();
  }

  async request(action, fields={}) {
    if (this.busy || this.loading || this.drag || (this.pending && !['preview','apply'].includes(action))) return;
    if (['apply','preview'].includes(action) && +$('ceiling').value < this.raw.maxLayer)
      return this.notice('Show all layers before editing.');
    this.busy = true;
    this.buttons();
    clearTimeout(this.timeout);
    this.view.say('');
    try {
      const response = await fetch('/api/edit', {method:'POST',
        headers:{'Content-Type':'application/json','X-Petit-Terra':'studio'},
        body:JSON.stringify({map:this.raw?.name, revision:this.raw?.revision, action, ...fields})});
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (action === 'capture') return data;
      if (action === 'create') {
        await this.view.open(data.name);
        return this.raw?.name === data.name;
      } else if (action === 'preview') {
        if (!this.pending) {
          this.choices.clear();
          this.nextSeed = (fields.ops[0].seed+1)%2147483648;
        }
        if (!data.changed) return this.notice(data.notes.join(' '));
        this.preview = data; this.pending = fields.ops;
        if (innerWidth <= 560) this.fold(true);
        const seed = fields.ops[0].seed;
        $('variant').hidden = seed == null;
        if (seed != null) { this.seed = seed; if ($('seed')) $('seed').value = seed; }
        const a = data.analysis;
        const rating = data.rating;
        if (seed != null) this.choices.set(seed,rating.score);
        $('choices').hidden = this.choices.size < 2;
        $('choices').replaceChildren(...[...this.choices].sort((a,b)=>b[1]-a[1]).map(([key,score]) =>
          new Option('Seed '+key+'   ·   Score '+score+' / 100',key,false,key===seed)));
        const delta = data.items.length-this.raw.items.length;
        $('summary').textContent = (seed == null ? '' : 'Seed '+seed+' · Score '+rating.score+'/100 · ')+
          (delta > 0 ? '+' : '')+delta+' objects · Peak load '+a.peakLoad+
          (seed == null ? '' : '\nAccess '+rating.access+'% · Balance '+rating.balance+'% · Work '+rating.work)+
          (a.disconnected.length ? ' · '+a.disconnected.length+' disconnected' : '');
        this.draw();
      } else {
        this.accept(data);
        if (data.changed === false || data.notes?.some(n => n.includes('skipped'))) this.notice(data.notes.join(' '));
      }
    } catch (error) {
      if (action === 'create') { $('newError').textContent = error.message; return false; }
      if (error.message.includes('map changed')) { this.pending = this.preview = null; this.draw(); }
      this.notice(error.message);
    } finally {
      this.busy = false; this.buttons();
    }
  }

  discard() {
    if (this.busy) return;
    this.pending = this.preview = null;
    this.draw();
  }

  saveBook(list) {
    try {
      localStorage.setItem(book, JSON.stringify(list));
      this.library = list; this.index = 0; this.pasting = false;
      configure(this);
    } catch { this.notice('Cannot save here. Check browser storage or remove an old blueprint.'); }
  }

  async capture() {
    const name = prompt('Blueprint name')?.trim();
    if (!name) return;
    const data = await this.request('capture', {rect:this.rect});
    if (data) this.saveBook([{name,data}, ...this.library]);
  }

  forget() {
    if (confirm('Delete this blueprint from this browser?')) this.saveBook(this.library.filter((_,i)=>i!==this.index));
  }

  clear() {
    const rect = this.rect;
    this.request('preview',{ops:[{op:'remove',rect},{op:'clear',rect}]});
  }

  generate(rect, start, end) {
    if (this.generator === 'town') {
      if (!$('seed').value || !$('seed').reportValidity()) return;
      return this.request('preview',{ops:[{op:'town',layout:$('layout').value,stage:$('stage').value,seed:+$('seed').value}]});
    }
    const op = {op:this.generator, ...(['route','river'].includes(this.generator) ? {start,end} : {rect})};
    for (const id of ['seed','density','width','houses','meander','top']) {
      const field = $(id);
      if (!field) continue;
      if (!field.value || !field.reportValidity()) return;
      op[id] = +field.value;
    }
    if ($('planting')) op.planting = $('planting').value;
    if ($('style')) op.style = $('style').value;
    if ($('crossings')) op.crossings = $('crossings').checked;
    this.request('preview', {ops:[op]});
  }

  get offset() {
    return ['Objects','Road','Erase'].includes(this.tool) || (this.tool === 'Create' && this.generator === 'route') ? .5 : 0;
  }

  syncGrid() {
    const half = this.tool === 'Objects' && this.item?.half && $('half')?.checked;
    this.view.grid(this.offset,half ? .5 : 1);
  }

  at(e) {
    const pos = this.view.point(e.clientX,e.clientY);
    if (!pos) return;
    const step = this.view.plan.snap;
    const even = brush.includes(this.tool) && +$('size').value === 2 && ['paint','line'].includes($('shape').value);
    const p = pos.map(v => even ? Math.round(v-this.offset) : Math.floor((v-this.offset)/step)*step);
    if (brush.includes(this.tool) && $('shape').value === 'corner') {
      const east = pos[0]-this.offset-p[0] >= .5, south = pos[1]-this.offset-p[1] >= .5;
      this.corner = south ? (east ? 2 : 3) : (east ? 1 : 0);
    }
    if (this.view.plan.t.inside(...p)) return p;
  }

  resetPointer() {
    this.drag = this.cursor = null;
    this.buttons();
    this.overlay();
  }

  bind(canvas) {
    canvas.addEventListener('pointerdown', e => {
      if (this.tool === 'Create' && this.generator === 'town') return;
      if (this.tool === 'Pan' || e.button !== 0 || this.pan || this.pending) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (this.occupied || !this.raw) return;
      const p = this.at(e);
      if (!p) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag = {id:e.pointerId,points:[p]};
      this.cursor = p; this.buttons(); this.overlay();
    }, true);
    canvas.addEventListener('pointermove', e => {
      if (this.tool === 'Pan' || this.pending || !this.raw) return;
      if (this.drag && this.drag.id !== e.pointerId) return;
      const p = this.at(e);
      if (p && this.drag && String(p) !== String(this.cursor)) this.drag.points.push(p);
      this.cursor = p;
      this.overlay();
    }, true);
    canvas.addEventListener('pointerleave', () => { if (!this.drag) { this.cursor = null; this.overlay(); } });
    for (const event of ['pointercancel','lostpointercapture']) canvas.addEventListener(event,e => {
      if (this.drag?.id === e.pointerId) this.resetPointer();
    });
    canvas.addEventListener('pointerup', e => {
      if (this.drag?.id !== e.pointerId) return;
      e.stopImmediatePropagation();
      const {points} = this.drag, p = this.at(e);
      if (p) points.push(p);
      this.resetPointer();
      this.finish(points, e.shiftKey);
    }, true);
  }

  cells(points) {
    return stroke(points,+$('size').value,$('shape').value,this.view.plan.t);
  }

  finish(points, preview) {
    const start = points[0], at = points.at(-1), rect = bounds(start, at);
    const tool = this.tool;
    let op;
    if (tool === 'Create') return this.generate(rect,start,at);
    if (tool === 'Select' && !this.pasting) {
      this.rect = rect; this.fold(false); configure(this); this.overlay(); return;
    }
    if (tool === 'Select') op = {op:'stamp', at, blueprint:this.library[this.index].data, turn:+$('turn').value};
    else if (tool === 'Objects') {
      if (!this.item) return;
      op=this.placement(at);
    } else {
      if ($('shape').value === 'corner') {
        op = {op:'corner',at,corner:this.corner,target:tool==='Road'?'road':'land'};
        return this.request(preview?'preview':'apply',{ops:[op]});
      }
      const name = {Land:$('mode')?.value,Water:'water',Road:'road',Erase:'remove'}[tool];
      op = {op:name, mask:mask(this.cells(points),this.raw.width)};
      if (name === 'fill') op.layer = +$('layer').value;
      if (name === 'road') op.style = $('style').value;
      if (name === 'remove') op.what = $('what').value;
    }
    this.request(preview || !brush.includes(tool) ? 'preview' : 'apply', {ops:[op]});
  }

  placement(at) {
    const op={op:'place',item:this.item.id,at};
    if(this.item.id==='building-myhouse') op.stage=$('stage').value;
    if(this.item.category==='bridge' && +$('span').value) op.span=+$('span').value;
    if(!$('turn').disabled) op.turn=+$('turn').value;
    return op;
  }

  // Pointer moves never start an edit. Only the latest settled tile may update the hint.
  probe(at) {
    const body=at ? JSON.stringify({map:this.raw.name,revision:this.raw.revision,
      action:'probe',placement:this.placement(at)}) : null;
    if(this.probeKey===body) return;
    this.probeKey=body;
    this.fit=null;
    clearTimeout(this.timer);
    this.check?.abort();
    const hint=$('fit');
    hint.hidden=!at;
    if(!at) return;
    hint.textContent='Checking site…';
    hint.className='';
    const controller=this.check=new AbortController();
    this.timer=setTimeout(async()=>{
      let data;
      try {
        const r=await fetch('/api/edit',{method:'POST',body,signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Petit-Terra':'studio'}});
        data=await r.json();
      } catch {
        if(controller.signal.aborted) return;
        hint.textContent='Site check unavailable';
        return;
      }
      if(controller.signal.aborted || body!==this.probeKey) return;
      this.fit=data;
      hint.className=data.valid?'valid':'blocked';
      hint.textContent=data.valid ? 'Fits · Regional load '+data.load.toLocaleString()+' / '+data.limit.toLocaleString()
        : data.error || data.reason;
      if(data.valid) {
        const meter=document.createElement('meter');
        meter.max=data.limit;
        meter.value=data.load;
        meter.setAttribute('aria-label','Regional load after placement');
        hint.append(meter);
      }
      this.overlay();
    },115);
  }

  overlay() {
    const {project, plan} = this.view, t = plan.t, c = $('ink'), g = c.getContext('2d');
    if (!t) return;
    const r = Math.min(2,devicePixelRatio);
    if (c.width !== Math.round(innerWidth*r) || c.height !== Math.round(innerHeight*r)) {
      c.width = Math.round(innerWidth*r); c.height = Math.round(innerHeight*r);
    }
    g.setTransform(r,0,0,r,0,0); g.clearRect(0,0,innerWidth,innerHeight);
    if ($('heat').checked && !plan.canvas.hidden) heatmap(g,plan);
    const checking=this.tool==='Objects' && this.item && !this.pending && +$('ceiling').value===this.raw.maxLayer;
    this.probe(checking ? this.cursor : null);
    if (this.pending) return;
    g.fillStyle = this.tool === 'Erase' ? '#ee724ba6' : '#ffe27775';
    g.strokeStyle = '#154c48'; g.lineWidth = 1.6;
    function box(x,y,w,h,outline=true) {
      const corners = [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
      g.beginPath();
      for (const p of corners) g.lineTo(...project(...p));
      g.closePath(); g.fill(); if (outline) g.stroke();
    }
    if (this.rect && ['Create','Select'].includes(this.tool) && !this.drag) box(...this.rect);
    const points = this.drag?.points ?? (this.cursor && [this.cursor]);
    if (!points || this.tool === 'Pan' || (this.tool === 'Create' && this.generator === 'town')) return;
    const [x,y] = points.at(-1), d = this.offset;
    if (brush.includes(this.tool)) {
      if ($('shape').value === 'corner') {
        return box(x+d+([1,2].includes(this.corner) ? .5 : 0),y+d+(this.corner>=2 ? .5 : 0),.5,.5);
      }
      const cells = this.cells(points);
      for (const i of cells) box(i%t.W+d, Math.floor(i/t.W)+d, 1, 1, cells.size <= 9);
    } else if (this.tool === 'Objects' || this.pasting) {
      const size = this.pasting ? this.library[this.index].data.size : this.itemSize;
      if(!size) return;
      if(this.fit) {
        g.fillStyle=this.fit.valid?'#50edac82':'#ff685d9a';
        g.strokeStyle=this.fit.valid?'#00734a':'#a22322';
      }
      const [u,v,a,b]=this.fit?.footprint ?? [x,y,...(+$('turn').value%2 && !$('turn').disabled ? [...size].reverse() : size)];
      box(u+d,v+d,a,b);
      if(this.tool==='Objects') {
        g.fillStyle='transparent';
        g.strokeStyle='#ffffff88';
        g.lineWidth=.9;
        for(let j=0;j<a;j++) for(let k=0;k<b;k++) box(u+d+j,v+d+k,Math.min(1,a-j),Math.min(1,b-k));
      }
    } else if (this.tool === 'Create' && ['route','river'].includes(this.generator)) {
      g.beginPath();
      for (const p of [points[0],points.at(-1)]) g.lineTo(...project(p[0]+d+.5,p[1]+d+.5));
      g.stroke(); box(x+d,y+d,1,1);
    } else box(...bounds(points[0],points.at(-1)));
  }
}
