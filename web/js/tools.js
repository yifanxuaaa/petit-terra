import { layouts, stages, $ } from './island.js';
import { shelf } from './inventory.js';
export { $ };

const paths = {
  Pan: 'M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7q0 7-7 7h-1q-3 0-5-3l-4-6q-1-3 2-2l3 3z',
  Land: 'M2 19 10 4l5 9 3-5 5 11z M7 10l3 2 3-2',
  Water: 'M12 2Q5 11 5 15a7 7 0 0 0 14 0Q19 11 12 2 M9 15q0 2 2 3',
  Road: 'M4 21 9 3m6 0 5 18M12 4v2m0 4v3m0 4v4',
  Objects: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5m-9 5v10M8 5l9 5',
  Erase: 'M10 19H6l-4-4L14 3l8 8-8 8z M7 10l8 8m-5 1h12',
  Select: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M3 12h.1M12 3h.1M21 12h.1M12 21h.1',
  Create: 'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9zM19 2v6m-3-3h6',
  home: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M9 12h6m-3-3v6',
  stack: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  display: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9 M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M12 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
};

export function toolbar(change) {
  for (const [id, d] of Object.entries(paths)) {
    const button = $(id) ?? document.createElement('button');
    button.innerHTML = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
    if (!$(id)) {
      button.append(id);
      button.onclick = () => change(id);
      $('tools').append(button);
    }
  }
}

const directions = ['0°', '90°', '180°', '270°'];
const guides = {
  settlement: 'Drag over flat ground for a square, linked cabins and trees. Allow 12 × 19 tiles or more.',
  landscape: 'Drag a region at least 26 × 32 tiles for a spring, waterfall, lake and woodland.',
  route: 'Drag between two points or buildings. The road can cross channels and single cliffs.',
  forest: 'Drag a region to plant a mix of trees, flowers and shrubs.',
  river: 'Drag from a spring to a lower or level tile. Leave room for both banks.'
};

// Build the settings for a single tool. Options from maps and local storage are text only.
export function configure(s) {
  const tool = s.tool, area = $('fields'), hints = $('hint');
  $('inventory').hidden=tool!=='Objects' || !!s.pending;
  area.replaceChildren();
  s.syncGrid();
  $('settings').hidden = tool === 'Pan';
  $('title').textContent = tool === 'Create' ? 'Generate' : tool;
  if (tool === 'Pan') return;
  const field = (id, label, element, fn) => {
    element.id = id; element.setAttribute('aria-label', label || id);
    if (label) {
      const row = document.createElement('label'); row.append(label, element); area.append(row);
    } else area.append(element);
    if (fn) element.onchange = fn;
    return element;
  };
  const select = (id, label, values, fn) => {
    const el = field(id, label, document.createElement('select'), fn);
    for (const v of values) el.add(Array.isArray(v) ? new Option(v[1], v[0]) : new Option(v, v));
    return el;
  };
  const number = (id, label, value, min, max, step=1) =>
    field(id, label, Object.assign(document.createElement('input'), {type:'number', min, max, step, value}));
  const action = (label, onclick, disabled, primary=false) => {
    const b = document.createElement('button');
    Object.assign(b, {textContent:label, onclick, disabled, className:primary ? 'primary' : ''});
    area.append(b);
  };
  const rotation = () => select('turn', 'Rotate', directions.map((d, i) => [i, d]));
  const style = () => select('style', 'Paving', ['stone', 'brick', 'dirt']);
  const refresh = () => configure(s);
  hints.textContent = 'Drag to paint. Hold Shift to preview, or Space to pan.';
  if (tool === 'Create') {
    const type = select('generate', '', [['town','Complete island'],['settlement','Settlement'],['landscape','Landscape'],['route','Connect roads'],['river','River'],['forest','Forest']],
      e => { s.generator = e.target.value; refresh(); });
    const gen = type.value = s.generator;
    if (gen === 'town') {
      select('layout','Layout',layouts);
      select('stage','Home',stages).value = 'villa';
      number('seed','Seed',s.seed,0,2147483647);
      action('Preview island',()=>s.generate(),false,true);
      hints.textContent = 'Use cleared Hexia or Taffeh. Includes ten neighbor sites, your house, shop, museum and paths to both landmarks.';
      return;
    }
    if (gen === 'settlement') number('houses', 'Cabins', 4, 1, s.raw.arbor ? 10 : 11);
    if (gen === 'route' || gen === 'settlement') style();
    if (['settlement','forest'].includes(gen)) select('planting','Planting',['mixed','garden','orchard','farm']);
    if (gen === 'route') field('crossings','Bridges & ramps',Object.assign(document.createElement('input'),{type:'checkbox',checked:true}));
    if (gen === 'landscape') number('top', 'Spring layer', Math.min(4,s.raw.maxLayer), 2, s.raw.maxLayer);
    if (['river','landscape'].includes(gen)) number('width','Width',3,1,gen === 'river' ? 7 : 5);
    if (gen === 'river') number('meander','Meander',.6,0,1,.05);
    if (!['river','route'].includes(gen)) number('density','Density',gen === 'forest' ? .38 : .22,0,1,.01);
    if (gen !== 'route') number('seed','Seed',s.seed,0,2147483647);
    if (s.rect && !['river','route'].includes(gen)) action('Preview on selection', () => s.generate(s.rect), false, true);
    hints.textContent = guides[gen];
  } else if (tool === 'Select') {
    const rect = s.rect;
    action('Save blueprint', () => s.capture(), !rect, true);
    action('Clear selection contents', () => s.clear(), !rect);
    if (s.library.length) {
      const box = select('library','',s.library.map(({name, data},i) => [i,name+' · '+data.size.join('×')]));
      box.value = s.index;
      box.onchange = () => {s.index = +box.value; s.pasting = false; refresh();};
      rotation();
      action(s.pasting ? 'Stop placing' : 'Place blueprint', () => {s.pasting = !s.pasting; refresh();}, false, true);
      action('Delete blueprint', () => s.forget(), false);
    }
    hints.textContent = s.pasting ? 'Click to preview the top-left corner.' :
      (rect ? rect[2]+' × '+rect[3]+' tiles selected. ' : '')+'Drag to select. Save whole objects, roads and terrain in this browser.';
  } else if (tool === 'Objects') {
    const search = field('search','',Object.assign(document.createElement('input'),{placeholder:'Search catalog',type:'search'}));
    const box = select('item','',[]), turn = rotation();
    const cards=shelf(search,box);
    const half = field('half','Half-tile snap',Object.assign(document.createElement('input'),{type:'checkbox'}));
    const stage = select('stage','Home',stages);
    const span = select('span','Gap',[[0,'Auto'],3,4,5,6]);
    const update = () => {
      const i = s.item;
      s.syncGrid();
      if (!i) { s.itemSize = null; hints.textContent = 'No matching objects.'; return; }
      s.itemSize = i.id === 'building-myhouse' ? [stage.selectedIndex<2 ? 5 : 7,4] :
        i.category === 'bridge' && +span.value ? [i.size[0],+span.value+1] : i.size;
      const [w,h] = turn.disabled || !(+turn.value%2) ? s.itemSize : [...s.itemSize].reverse();
      const crossing = ['bridge','ramp'].includes(i.category);
      const note = crossing ? ' · '+(i.category==='bridge' ? '3–6 gap, equal banks' : 'one layer, 4 support rows') :
        ' · '+i.load+' load';
      hints.textContent = w+' × '+h+' tiles'+note+'. Click to preview.';
    };
    half.onchange = turn.onchange = stage.onchange = span.onchange = update;
    box.onchange = () => {
      cards.select();
      const item = s.item = s.catalog.find(i => i.id === box.value);
      turn.disabled = !item?.rotate || ['bridge','ramp'].includes(item.category);
      half.disabled = !item?.half;
      stage.parentElement.hidden = item?.id !== 'building-myhouse';
      span.parentElement.hidden = item?.category !== 'bridge';
      turn.value = item?.id.endsWith('-cabin') && s.raw.arbor ? 1 : 0;
      update();
    };
    search.oninput = () => {
      const names = {'building-myhouse':'player house home','facility-shop':'Glenn’s Goods shop','facility-pavilion':'museum Omni-Gallery Ecohouse'};
      const list = cards.filter(s.catalog.filter(i => i.category !== 'road' &&
        [i.id,i.category,names[i.id],i.id.endsWith('-cabin')?'neighbor house':''].join(' ').toLowerCase().includes(search.value.toLowerCase())));
      cards.fill(list);
      box.replaceChildren(...list.map(i => new Option(i.id,i.id)));
      if (list.some(i => i.id === s.item?.id)) box.value = s.item.id;
      box.onchange();
    };
    search.oninput();
  } else {
    if (tool === 'Land') {
      const mode = select('mode','Action',['raise','lower','fill','clear'], () => { layer.parentElement.hidden = mode.value !== 'fill'; });
      const layer = number('layer','Layer',2,1,s.raw.maxLayer);
      mode.onchange();
    }
    if (tool === 'Road') {
      const road = style();
      for (const i of s.catalog.filter(i => i.category === 'road')) road.add(new Option(i.id, i.id));
    }
    if (tool === 'Erase') select('what','Remove',['all','objects','roads']);
    const brushes = [['paint','Freehand'],['line','Line'],['box','Rectangle']];
    if (tool !== 'Erase') brushes.push(['corner','Refine corner']);
    const shape = select('shape','Brush',brushes, () => {
      size.parentElement.hidden = ['box','corner'].includes(shape.value);
      hints.textContent = shape.value === 'corner' ?
        (tool === 'Road' ? 'Click a paved corner to round or square it.' : 'Click the land side of a cliff or shoreline corner to toggle rounding.') :
        'Drag to paint. Hold Shift to preview, or Space to pan.';
    });
    const sizes = s.raw.arbor ? [1,2,3] : [1,2,3,5,7,9,13];
    const size = select('size','Size',sizes.map(i=>[i,i<=3 ? i+' × '+i : 'Circle · '+i]));
    size.value = tool === 'Water' ? 3 : 1;
    if (tool === 'Erase') hints.textContent = 'Erase objects and paths. To reset terrain, use Land → clear.';
  }
}
