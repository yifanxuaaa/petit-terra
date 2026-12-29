// Turns tiles into land: flat grassy tops with rounded corners, a grass lip that hangs over each
// edge, and banded soil below it.
import { DIP, PAD, SAND_TOP } from './terrain.js';
import { Mesh, mix, rgb } from './mesh.js';

const R = .46, ARC = 7;
export const GREENS = ['#a9dc62', '#96d256', '#83c74b', '#71bb43', '#61ae3c', '#53a037', '#479233', '#3d8430', '#35772c', '#2e6b29'].map(rgb);
const SOIL = [rgb('#cfa26c'), rgb('#bd8f5d')], DEEP = rgb('#8f6b4a'), ROCK = rgb('#8d8672'), SAND = rgb('#f3dba0'), BEDS = rgb('#c8b98a');
// Corner: its place in the tile and the two sides that meet there.
const CORNERS = [[0, 0, 'n', 'w'], [1, 0, 'n', 'e'], [1, 1, 's', 'e'], [0, 1, 's', 'w']];
const SIDES = { n: [0, -1, 0, 1], e: [1, 0, 1, 2], s: [0, 1, 2, 3], w: [-1, 0, 3, 0] };

const drape = (x, z) => .2 + .055 * Math.sin(x * 5.1 + z * 3.7) + .045 * Math.sin(x * 12.3 - z * 9.1);

/** A strip of cliff along `path` ([x, z, normal x, normal z] points), from `top` to `foot`. */
function wall(m, path, top, foot, green) {
  if (top - foot < .02) return;
  const rows = [];
  const tall = top - foot;
  for (const [x, z, nx, nz] of path) {
    const at = (o, y, up, c) => m.v(x + nx * o, y, z + nz * o, nx * Math.sqrt(1 - up * up), up, nz * Math.sqrt(1 - up * up), c);
    const col = [];
    let from = top;
    if (green) {
      const d = Math.min(drape(x, z), tall * .8), k = Math.min(1, tall * 2);
      const low = mix(green, DEEP, .22);
      col.push(at(0, top, 1, green), at(.045 * k, top - .03 * k, .75, green), at(.075 * k, top - d * .45, .12, mix(green, low, .5)), at(.05 * k, top - d, -.2, low));
      from = top - d;
    }
    const soil = [];
    const swell = .04*Math.sin(x*4.2+z*3.7)+.07;
    const tone = (y) => { const band = SOIL[Math.abs(Math.floor(y + .001)) % 2]; return green ? mix(DEEP, band, Math.min(1, .35 + (y - foot) * .7)) : ROCK; };
    soil.push(at(0, from + (green ? .04 : 0), 0, green ? DEEP : ROCK));
    if (green && tall > .6) soil.push(at(swell*.4, from-.12, .25, tone(from-.12)));
    for (let y = Math.ceil(top - .5) - (Number.isInteger(top) ? 1 : 0) || 0; y > foot + .02; y--) if (y < top - .49) {
      const lip = swell*(.72+.26*Math.cos(7*y+x+z));
      soil.push(at(lip,y+.13,.23,tone(y)), at(lip*.8,y,-.3,tone(y)), at(0,Math.max(foot,y-.07),.27,tone(y-.01)));
    }
    if (green && tall > .85) soil.push(at(.065,foot+.12,.36,mix(DEEP,SOIL[0],.65)));
    soil.push(at(0, foot, 0, green ? mix(DEEP, SOIL[0], .3) : ROCK));
    rows.push([col, soil]);
  }
  for (let i = 1; i < rows.length; i++) for (const part of [0, 1]) {
    const a = rows[i - 1][part], b = rows[i][part];
    for (let j = 1; j < Math.min(a.length, b.length); j++) m.quad(a[j - 1], b[j - 1], b[j], a[j]);
  }
}

/** Fill `solid` with the land of one block of tiles, and `wet` with water that shows in cut corners. */
export function buildLand(t, x0, y0, x1, y1) {
  const solid = new Mesh(), wet = new Mesh();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (t.isBeach(x, y)) continue;
    const water = t.isWater(x, y), top = t.solid(x, y);
    const near = { n: t.solid(x, y - 1), e: t.solid(x + 1, y), s: t.solid(x, y + 1), w: t.solid(x - 1, y) };
    const green = water ? null : GREENS[t.lv(x, y)];
    const cut = CORNERS.map(([cx, cz, a, b], corner) => {
      if (t.corners['land:'+t.at(x,y)] & (1 << corner)) return null;
      const dx = cx * 2 - 1, dz = cz * 2 - 1, d = t.solid(x + dx, y + dz);
      if (water || near[a] >= top || near[b] >= top || d >= top) return null;
      const m = Math.max(near[a], near[b], d);
      // A bank beside a waterfall stays square, so the sheet of water meets it cleanly.
      if ([[x + dx, y], [x, y + dz], [x + dx, y + dz]].some((c) => t.isWater(...c)) && Math.min(near[a], near[b], d) < m) return null;
      const from = m === d ? [x + dx, y + dz] : m === near[a] ? [x, y + dz] : [x + dx, y];
      return { m, from };
    });
    // The top face: a fan around the tile's middle, following the rounded corners.
    const ring = [];
    CORNERS.forEach(([cx, cz], i) => {
      if (!cut[i]) return ring.push([x + cx, y + cz]);
      const ox = x + (cx ? 1 - R : R), oz = y + (cz ? 1 - R : R), start = Math.PI + i * Math.PI / 2;
      for (let k = 0; k <= ARC; k++) { const a = start + k / ARC * Math.PI / 2; ring.push([ox + Math.cos(a) * R, oz + Math.sin(a) * R]); }
    });
    const tint = water ? BEDS : green;
    const mid = solid.v(x + .5, top, y + .5, 0, 1, 0, tint), rim = ring.map(([a, b]) => solid.v(a, top, b, 0, 1, 0, tint));
    rim.forEach((v, i) => solid.tri(mid, v, rim[(i + 1) % rim.length]));

    for (const [side, [nx, nz, c1, c2]] of Object.entries(SIDES)) {
      if (near[side] >= top) continue;
      const beach = t.isBeach(x + nx, y + nz), foot = beach ? SAND_TOP - .5 : near[side];
      const [ax, az] = CORNERS[c1], [bx, bz] = CORNERS[c2];
      const s = cut[c1] ? R : 0, e = cut[c2] ? 1 - R : 1, path = [];
      for (let k = 0; k <= 4; k++) { const f = s + (e - s) * k / 4; path.push([x + ax + (bx - ax) * f, y + az + (bz - az) * f, nx, nz]); }
      wall(solid, path, top, foot, green);
      for (const [c, a, b] of [[c1, 0, R], [c2, 1 - R, 1]]) if (cut[c] && cut[c].m > near[side]) {
        const from = cut[c].from, grass = !t.isWater(...from) && !t.isBeach(...from);
        wall(solid, [a, (a + b) / 2, b].map((f) => [x + ax + (bx - ax) * f, y + az + (bz - az) * f, nx, nz]), cut[c].m, foot, grass ? GREENS[t.lv(...from)] : null);
      }
    }
    cut.forEach((c, i) => {
      if (!c) {
        // A square outer corner still needs its grass lip carried around, or its open ends show.
        const [px, pz, a, b] = CORNERS[i], foot = Math.max(near[a], near[b]);
        if (green && foot < top) wall(solid, Array.from({ length: ARC + 1 }, (_, k) => { const q = Math.PI + (i + k / ARC) * Math.PI / 2; return [x + px, y + pz, Math.cos(q), Math.sin(q)]; }), top, foot, green);
        return;
      }
      const [cx, cz] = CORNERS[i], ox = x + (cx ? 1 - R : R), oz = y + (cz ? 1 - R : R), start = Math.PI + i * Math.PI / 2, arc = [];
      for (let k = 0; k <= ARC; k++) { const a = start + k / ARC * Math.PI / 2; arc.push([ox + Math.cos(a) * R, oz + Math.sin(a) * R, Math.cos(a), Math.sin(a)]); }
      const sand = t.isBeach(...c.from), pool = t.isWater(...c.from);
      wall(solid, arc, top, sand ? c.m - .5 : c.m, green);
      // The lower ground that shows where the corner was rounded away.
      const patch = (mesh, h, tone) => {
        const v = mesh.v(x + cx, h, y + cz, 0, 1, 0, tone), a = arc.map(([p, q]) => mesh.v(p, h, q, 0, 1, 0, tone));
        for (let k = 1; k < a.length; k++) mesh.tri(v, a[k - 1], a[k]);
      };
      patch(solid, c.m, sand ? SAND : pool ? BEDS : GREENS[t.lv(...c.from)]);
      if (pool) patch(wet, t.lv(...c.from) - DIP, [1, 1, 1]);
    });
  }
  return { solid, wet };
}

/** The beach and the sea floor near it, as one smooth sheet. */
export function buildBeach(t) {
  const m = new Mesh(), n = t.W + 2 * PAD + 1, rows = t.H + 2 * PAD, wetSand = rgb('#d9b97c'), floor = rgb('#8fb8a0'), at = new Map();
  const vertex = (x, y) => {
    const key = y * n + x;
    if (at.has(key)) return at.get(key);
    const h = t.shore[key], g = (a, b) => t.shore[Math.min(rows, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))];
    const nx = (g(x - 1, y) - g(x + 1, y)) / 2, nz = (g(x, y - 1) - g(x, y + 1)) / 2, l = Math.hypot(nx, 1, nz);
    const c = h > -.42 ? mix(wetSand, SAND, Math.min(1, (h + .42) / .12)) : mix(wetSand, floor, Math.min(1, (-.42 - h) / 1.3));
    const v = m.v(x - PAD, h, y - PAD, nx / l, 1 / l, nz / l, c);
    at.set(key, v);
    return v;
  };
  for (let y = 0; y < rows; y++) for (let x = 0; x < n - 1; x++) if (t.isBeach(x - PAD, y - PAD)) m.quad(vertex(x, y), vertex(x + 1, y), vertex(x + 1, y + 1), vertex(x, y + 1));
  return m;
}

/** Still water and waterfalls for one block of tiles. */
export function buildWater(t, x0, y0, x1, y1, still, falls, splashes) {
  const white = [1, 1, 1];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!t.isWater(x, y)) continue;
    const h = t.lv(x, y) - DIP;
    still.quad(still.v(x, h, y, 0, 1, 0, white), still.v(x + 1, h, y, 0, 1, 0, white), still.v(x + 1, h, y + 1, 0, 1, 0, white), still.v(x, h, y + 1, 0, 1, 0, white));
    for (const [nx, nz, c1, c2] of Object.values(SIDES)) {
      const a = x + nx, b = y + nz, low = t.isWater(a, b) ? t.lv(a, b) - DIP : t.solid(a, b);
      if (low >= h - .05) continue;
      const [ax, az] = CORNERS[c1], [bx, bz] = CORNERS[c2], drop = h - low;
      const curve = [[0, 0], [.07, .02], [.12, .1], [.15, .28], ...Array.from({ length: Math.ceil(drop * 2) }, (_, k) => [.16, .28 + (drop - .28) * (k + 1) / Math.ceil(drop * 2)])];
      const lines = [[ax, az], [bx, bz]].map(([cx, cz]) => curve.map(([o, d], k) =>
        falls.v(x + cx + nx * o, h - Math.min(d, drop), y + cz + nz * o, nx * Math.min(1, k / 3), Math.max(0, 1 - k / 3), nz * Math.min(1, k / 3), [Math.min(1, d / .3), Math.max(0, 1 - (drop - d) / .5), 0], nx ? y + cz : x + cx, d)));
      for (let k = 1; k < curve.length; k++) falls.quad(lines[0][k - 1], lines[1][k - 1], lines[1][k], lines[0][k]);
      // Close the sides of the sheet where the waterfall ends, so no gap shows behind it.
      for (const [e, s] of [[0, -1], [1, 1]]) {
        const [cx, cz] = e ? [bx, bz] : [ax, az], [tx, tz] = [(bx - ax) * s, (bz - az) * s];
        if (t.isWater(x + tx, y + tz) && t.lv(x + tx, y + tz) === t.lv(x, y) && t.solid(a + tx, b + tz) < h - .5) continue;
        const side = curve.map(([o, d]) => [0, o].map((q) => falls.v(x + cx + nx * q, h - Math.min(d, drop), y + cz + nz * q, tx, 0, tz, [1, Math.max(0, 1 - (drop - d) / .5), 0], q, d)));
        for (let k = 1; k < side.length; k++) falls.quad(side[k - 1][0], side[k - 1][1], side[k][1], side[k][0]);
      }
      splashes.push([x + .5 + nx * .72, low, y + .5 + nz * .72, nx, nz]);
    }
  }
}
