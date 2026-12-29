import { CHUNK, regionName } from './terrain.js';

export function bounds([x, y], [u, v]) {
  return [Math.min(x, u), Math.min(y, v), Math.abs(x-u)+1, Math.abs(y-v)+1];
}

// Interpolate fast pointer moves. A stroke edits each tile exactly once.
export function stroke(positions, size, shape, t) {
  const cells = new Set(), radius = Math.floor(size/2), end = size-radius-1;
  const add = (x, y) => { if (t.inside(x, y)) cells.add(y*t.W+x); };
  if (shape === 'box') {
    const [x, y, w, h] = bounds(positions[0], positions.at(-1));
    for (let a = x; a < x+w; a++) for (let b = y; b < y+h; b++) add(a, b);
  } else {
    const points = shape === 'line' ? [positions[0], positions.at(-1)] : positions;
    let [x, y] = points[0];
    for (const [u, v] of points) {
      const n = Math.max(1, Math.abs(u-x), Math.abs(v-y));
      for (let i = 0; i <= n; i++) {
        const a = Math.round(x+(u-x)*i/n), b = Math.round(y+(v-y)*i/n);
        for (let dx = -radius; dx <= end; dx++) for (let dy = -radius; dy <= end; dy++)
          if (size <= 3 || Math.hypot(dx, dy) <= radius+.25) add(a+dx, b+dy);
      }
      x = u; y = v;
    }
  }
  return cells;
}

export function mask(cells, w) {
  let x = w, y = Infinity, a = 0, b = 0;
  for (const i of cells) {
    x = Math.min(x, i%w); y = Math.min(y, Math.floor(i/w));
    a = Math.max(a, i%w); b = Math.max(b, Math.floor(i/w));
  }
  const rows = [];
  for (let v = y; v <= b; v++) {
    let row = '';
    for (let u = x; u <= a; u++) row += cells.has(v*w+u) ? '#' : '.';
    rows.push(row);
  }
  return {at: [x, y], rows};
}

export function heatmap(g, plan) {
  const { t, scale } = plan, size = scale*CHUNK;
  g.font = 'bold 12px system-ui'; g.textAlign = 'center';
  for (const [key, value] of Object.entries(t.loads)) {
    const [cx, cy] = key.split(',').map(Number);
    const x = innerWidth/2+(t.origin[0]+.5+CHUNK*cx-plan.x)*scale;
    const y = innerHeight/2+(t.origin[1]+.5+CHUNK*cy-plan.y)*scale;
    g.fillStyle = value > 9000 ? '#cb3726a6' : value > 6000 ? '#e8931f9c' : '#1d775789';
    g.fillRect(x, y, size, size);
    g.strokeStyle = '#fff9'; g.strokeRect(x, y, size, size);
    g.fillStyle = '#103633'; g.fillRect(x+size/2-32, y+size/2-11, 64, 22);
    g.fillStyle = 'white'; g.fillText(regionName(cx,cy)+' · '+Math.round(value), x+size/2, y+size/2+4);
  }
}

// Section view is read-only. Never send clipped heights or missing objects to the server.
export function section(data, ceiling) {
  if (ceiling >= data.maxLayer) return data;
  const level = [...data.level], kind = [...data.kind], road = [...data.road], surfaces = {...data.surfaces};
  for (let i = 0; i < level.length; i++) if (+level[i] >= ceiling) {
    level[i] = ceiling-1; kind[i] = 1; road[i] = 0; delete surfaces[i];
  }
  return {...data, level: level.join(''), kind: kind.join(''), road: road.join(''), surfaces,
    items: data.items.filter(i => i.base < ceiling)};
}
