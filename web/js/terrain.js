// The map as the viewer reads it. A tile's top is its height in layers above the ground.
export const SEA = 0, SAND = 1, GRASS = 2, RIM = 4;
export const NONE = 0, LAND = 1, WATER = 2;
export const BED = .5, DIP = .14, SAND_TOP = -.2, SEA_LEVEL = -.55;
export const CHUNK = 16;
export const regionName = (x,y) => String.fromCharCode(65+y)+(x+1);
/** Extra tiles of sea floor around the map, so the shallows fade out past its edge. */
export const PAD = 18;

export class Terrain {
  constructor(d) {
    Object.assign(this, { name: d.name, stamp: d.stamp, W: d.width, H: d.height, origin: d.chunkOrigin, landmarks: d.landmarks, planet: d.planet });
    const digits = (s) => Uint8Array.from(s, Number);
    this.zones = digits(d.zones); this.kind = digits(d.kind); this.level = digits(d.level);
    this.road = digits(d.road); this.items = d.items; this.cover = this.road.slice(); this.owner = new Map();
    this.surfaces = d.surfaces ?? {};
    this.loads = d.loads ?? {};
    this.corners = d.corners ?? {};
    for (const i of this.items) {
      for (let y = Math.floor(i.y); y < i.y + i.size[1]; y++) for (let x = Math.floor(i.x); x < i.x + i.size[0]; x++) {
        const key = this.at(x, y);
        if (!this.owner.has(key)) this.owner.set(key, []);
        this.owner.get(key).push(i);
        if (i.size[0] > 1) this.cover[key] = 9;
      }
    }
    this.shore = this.#shoreHeights();
  }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  at(x, y) { return y * this.W + x; }
  isWater(x, y) { return this.inside(x, y) && this.kind[this.at(x, y)] === WATER; }
  isBeach(x, y) { return !this.inside(x, y) || (this.kind[this.at(x, y)] === NONE && this.zones[this.at(x, y)] !== GRASS); }
  lv(x, y) { return this.inside(x, y) ? this.level[this.at(x, y)] : 0; }
  /** The solid top: land at its layer, a water bed below its surface, or the top of the sand. */
  solid(x, y) { return this.isBeach(x, y) ? SAND_TOP : this.isWater(x, y) ? this.lv(x, y) - BED : this.lv(x, y); }
  /** What a person sees or stands on at a point. */
  surface(px, pz) {
    const x = Math.floor(px), y = Math.floor(pz);
    if (this.isWater(x, y)) return this.lv(x, y) - DIP;
    return this.isBeach(x, y) ? Math.max(SEA_LEVEL, this.sand(px, pz)) : this.lv(x, y);
  }
  sand(px, pz) {
    px += PAD; pz += PAD;
    const n = this.W + 2 * PAD + 1, s = this.shore;
    if (px < 0 || pz < 0 || px >= n - 1 || pz >= this.H + 2 * PAD) return -2.4;
    const x = Math.floor(px), y = Math.floor(pz), a = px - x, b = pz - y;
    return (s[y * n + x] * (1 - a) + s[y * n + x + 1] * a) * (1 - b) + (s[(y + 1) * n + x] * (1 - a) + s[(y + 1) * n + x + 1] * a) * b;
  }
  describe(px, py, offset=0, step=1) {
    const x = Math.floor(px), y = Math.floor(py), ox = Math.floor(px - .5), oy = Math.floor(py - .5);
    if (!this.inside(x, y)) return 'Open sea';
    const i = this.at(x, y), z = this.zones[i];
    const what = this.kind[i] === WATER ? 'water' : this.kind[i] === LAND || z === GRASS ? 'land' : z === SEA ? 'sea' : 'beach';
    // Objects and roads are counted on their own grid, half a tile down and right of the land's.
    const owners = this.inside(ox, oy) && this.owner.get(this.at(ox, oy));
    const o = owners && owners.findLast((item) => px >= item.x + .5 && py >= item.y + .5 &&
      px < item.x + .5 + item.size[0] && py < item.y + .5 + item.size[1]);
    const road = this.inside(ox, oy) && this.surfaces[this.at(ox, oy)];
    const extra = o ? ` · ${o.color ? o.color + ' ' : ''}${o.catalogId ?? o.kind} ${o.size.join("×")} · support ${o.measurements.support.join("×")} at x ${o.x}, y ${o.y}` : road ? ` · ${road}` : '';
    const area = [Math.floor((ox - this.origin[0]) / CHUNK), Math.floor((oy - this.origin[1]) / CHUNK)];
    const ground = what === 'sea' || what === 'beach' ? what : `layer ${this.level[i] + 1} ${what}`;
    const snap = v => Math.floor((v-offset)/step)*step;
    return `x ${snap(px)}, y ${snap(py)} · ${ground}${extra} · ${regionName(...area)} · load ${this.loads[area.join(',')] ?? 0}/10000`;
  }

  /** Sand heights at tile corners: a gentle slope from the grass down under the sea. */
  #shoreHeights() {
    const W = this.W + 2 * PAD, H = this.H + 2 * PAD, far = 40, d = new Float32Array(W * H), zone = new Uint8Array(W * H).fill(SEA);
    for (let y = 0; y < this.H; y++) zone.set(this.zones.subarray(y * this.W, (y + 1) * this.W), (y + PAD) * W + PAD);
    const sea = (i) => zone[i] === SEA;
    const spread = (seed) => {
      const f = new Float32Array(W * H).fill(far);
      for (let i = 0; i < f.length; i++) if (seed(i)) f[i] = 0;
      const pull = (x, y, dx, dy, c) => { const a = x + dx, b = y + dy; if (a >= 0 && b >= 0 && a < W && b < H) f[y * W + x] = Math.min(f[y * W + x], f[b * W + a] + c); };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { pull(x, y, -1, 0, 1); pull(x, y, 0, -1, 1); pull(x, y, -1, -1, 1.41); pull(x, y, 1, -1, 1.41); }
      for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { pull(x, y, 1, 0, 1); pull(x, y, 0, 1, 1); pull(x, y, 1, 1, 1.41); pull(x, y, -1, 1, 1.41); }
      return f;
    };
    const toSea = spread(sea), toLand = spread((i) => !sea(i));
    for (let i = 0; i < d.length; i++) d[i] = sea(i) ? .5 - toLand[i] : toSea[i] - .5;
    let v = new Float32Array((W + 1) * (H + 1));
    for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
      let s = 0, n = 0;
      for (const [a, b] of [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]) if (a >= 0 && b >= 0 && a < W && b < H) { s += d[b * W + a]; n++; }
      v[y * (W + 1) + x] = s / n;
    }
    for (let pass = 0; pass < 3; pass++) {
      const o = v.slice(), n = W + 1;
      for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) { const i = y * n + x; o[i] = (v[i] * 2 + v[i - 1] + v[i + 1] + v[i - n] + v[i + n]) / 6; }
      v = o;
    }
    return v.map((s,i)=>{
      // Modulate the shallow shelf continuously across tile and chunk boundaries.
      const x=i%(W+1), z=Math.floor(i/(W+1));
      const ripple=.44*Math.sin(x*.62+z*.31)+.26*Math.cos(z*.91-x*.47);
      const shelf=s+ripple*Math.max(0,1-Math.abs(s)/4);
      return shelf>0 ? Math.min(SAND_TOP,SEA_LEVEL+shelf*.075) : Math.max(-2.4,SEA_LEVEL+shelf*.17);
    });
  }
}
