export const $ = id => document.getElementById(id);

export const layouts = [['village','Compact village'],['country','Countryside'],['riverside','Riverside'],['hamlets','Small communities']];
export const stages = [['starter','Starter · 5×4'],['small','Small cottage · 5×4'],['charming','Charming · 7×4'],['bright','Bright · 7×4'],['villa','Cozy villa · 7×4']];

export function newIsland(studio) {
  const dialog = $('newIsland');
  for (const [id,list] of [['newLayout',layouts],['newStage',stages],['upgrade',stages]])
    for (const [value,label] of list) $(id).add(new Option(label,value));
  $('upgrade').insertBefore(new Option('Keep existing',''),$('upgrade').firstChild);
  $('newStage').value = 'villa';
  dialog.querySelector('.close').onclick = () => dialog.close();
  $('create').onclick = () => {
    $('newError').textContent = ''; $('islandName').value = '';
    dialog.showModal(); $('islandName').focus();
  };
  function refresh() {
    const demo = $('planet').value === 'island';
    if (demo) { $('start').value = 'flat'; $('newMode').value = 'creative'; }
    $('start').disabled = $('newMode').disabled = demo;
    const town = $('start').value === 'town';
    $('newLayout').parentElement.hidden = $('newStage').parentElement.hidden = !town;
    $('newLevel').parentElement.hidden = $('newLevel').disabled = $('newMode').value === 'creative';
    $('newHelp').textContent = town ? 'Create a cleared map, then preview ten neighbor sites, civic buildings and connected paths.' :
      demo ? 'An example coastline with a different harbor location.' : '169 × 140 tiles. The fixed square and harbor stay in place.';
    $('confirmNew').textContent = town ? 'Create & preview' : 'Create island';
  }
  for (const id of ['planet','start','newMode']) $(id).onchange = refresh;
  refresh();
  $('islandForm').onsubmit = async e => {
    e.preventDefault();
    const town = $('start').value === 'town';
    $('confirmNew').disabled = true;
    const ok = await studio.request('create', {map:$('islandName').value.trim(), planet:$('planet').value,
      start:town ? 'flat' : $('start').value, arbor:$('newLevel').disabled ? null : +$('newLevel').value});
    $('confirmNew').disabled = false;
    if (!ok) return;
    dialog.close();
    if (town) await studio.request('preview',{ops:[{op:'town',seed:1,layout:$('newLayout').value,stage:$('newStage').value}]});
  };
  $('profileMode').onchange = () => {
    $('profileLevel').parentElement.hidden = $('profileLevel').disabled = $('profileMode').value === 'creative';
  };
  $('profile').onsubmit = e => {
    e.preventDefault();
    const ops = [{op:'profile',arbor:$('profileLevel').disabled ? null : +$('profileLevel').value}];
    if ($('upgrade').value && $('upgrade').value !== studio.raw.items.find(i=>i.catalogId==='building-myhouse')?.stage) ops.push({op:'upgrade',stage:$('upgrade').value});
    studio.request('apply',{ops});
  };
}

export function checklist(data) {
  const {analysis:a, arbor, planet} = data, r = a.requirements, info = a.advice;
  const name = {hexia:'Hexia',tafa:'Taffeh',island:'Synthetic'}[planet] ?? 'Custom';
  $('mapInfo').textContent = name+' · '+data.width+' × '+data.height+' · '+(arbor ? 'Arbor '+arbor : 'Creative');
  $('profileMode').value = arbor ? 'game' : 'creative';
  $('profileLevel').value = arbor ?? 31; $('profileMode').onchange();
  const home = data.items.find(i=>i.catalogId==='building-myhouse');
  $('upgrade').parentElement.hidden = !home;
  $('upgrade').value = home?.stage ?? '';
  const title = {square:['Square & Luca Arbor','20×27'], harbor:['Planet station','16×20'],
    player:['Player house',home?.size.join('×') ?? '5–7×4'], shop:['Glenn’s Goods','7×7'],
    museum:['Omni-Gallery','4×6'], neighbors:['Neighbor sites',r.neighbors+' / 10'],
    entrances:['Entrances',a.buildings-a.disconnected.length+' / '+a.buildings],
    load:['Peak load',Math.ceil(a.peakLoad).toLocaleString()+' / 10k']};
  $('total').textContent = Object.values(r.checks).filter(Boolean).length+' / 8';
  $('checklist').replaceChildren(...Object.entries(r.checks).map(([key,done])=>{
    const row = document.createElement('div'), mark = document.createElement('b'), note = document.createElement('small');
    mark.textContent = done ? '✓' : '–'; row.className = done ? 'ok' : '';
    note.textContent = title[key][1]; row.append(mark,title[key][0],note); return row;
  }));
  $('capacity').textContent = (arbor ? r.capacity+' unlocked · '+r.reserved+' reserved for later' : 'Creative · 10 sites recommended')+
    '\n'+(r.approaches.center && r.approaches.harbor ? 'Paths reach the square and pier approach.' : 'Check the paths to the square and pier.');
  const habitats = [['lowland','Lowland pond'],['mountain','Mountain pond'],['wideWater','3-wide water'],['pool','Waterfall pool']];
  $('advice').textContent = info.plots+' / '+(info.plotLimit ?? '∞')+' plots · '+info.emptyPlots+' empty\n'+
    info.batches+' batches at up to 6 plots each\n'+
    Math.floor((10000-a.peakLoad)/200)+' more crops by peak-region load alone\n\nFishing suggestions · 6×6 ponds\n'+
    habitats.map(([k,label])=>(info[k]?'✓  ':'–  ')+label).join('\n');
}
