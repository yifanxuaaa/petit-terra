// The 2D plan: the same map from straight above, with tile and area lines.
import { CHUNK, SEA, WATER, regionName } from './terrain.js';
import { COLOR, ROAD } from './things.js';

const GREEN = ['#b7dc82', '#a3d068', '#8fc457', '#7bb648', '#69a63e', '#589636', '#498630', '#3d762b', '#336727', '#2a5822'];
const K = 12;

export class Plan {
  constructor(canvas) { this.canvas = canvas; this.g = canvas.getContext('2d'); this.x = 84; this.y = 70; this.scale = 6; this.grid = false; }

  show(t) {
    this.t = t;
    const c = this.base = document.createElement('canvas'), g = c.getContext('2d');
    c.width = t.W * K; c.height = t.H * K;
    for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) {
      const i = t.at(x, y), beach = t.isBeach(x, y);
      g.fillStyle = beach ? (t.zones[i] === SEA ? '#7cc7ea' : '#f5e0a6') : t.kind[i] === WATER ? `hsl(202 80% ${62 + t.level[i] * 2.4}%)` : GREEN[t.level[i]];
      g.fillRect(x * K, y * K, K, K);
    }
    // Drops: a dark edge on the high side and a soft shadow below; waterfalls are white.
    for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) {
      if (t.isBeach(x, y)) continue;
      const h = t.lv(x, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const beach = t.isBeach(x + dx, y + dy), d = beach ? .5 : h - t.lv(x + dx, y + dy);
        if (d <= 0) continue;
        const fall = t.isWater(x, y), a = fall ? 4 : 1.6, s = Math.min(6, 2 + d * 1.5);
        const strip = (n, out, color) => { g.fillStyle = color; const o = out ? 0 : -n; g.fillRect((x + (dx > 0 ? 1 : 0)) * K + (dx > 0 ? o : dx < 0 ? -n - o : 0), (y + (dy > 0 ? 1 : 0)) * K + (dy > 0 ? o : dy < 0 ? -n - o : 0), dx ? n : K, dy ? n : K); };
        strip(a, false, fall ? '#ffffff' : beach ? '#8fae5e' : '#3f5f2a');
        if (!fall && !beach && (dx > 0 || dy > 0)) strip(s, true, 'rgba(30,50,20,.2)');
      }
    }
    // Exposed corners are rounded by default. Square overrides leave the full tile intact.
    for (let y=1;y<t.H-1;y++) for (let x=1;x<t.W-1;x++) {
      if (t.isBeach(x,y) || t.isWater(x,y)) continue;
      const bits = t.corners['land:'+t.at(x,y)] || 0;
      for (let k=0;k<4;k++) {
        if (bits & (1<<k)) continue;
        const dx=k===0 || k===3 ? -1 : 1, dy=k<2 ? -1 : 1, top=t.lv(x,y);
        if (t.solid(x+dx,y)>=top || t.solid(x,y+dy)>=top || t.solid(x+dx,y+dy)>=top) continue;
        const r=K*.46;
        g.save(); g.translate((x+(dx>0))*K,(y+(dy>0))*K); g.scale(-dx,-dy);
        g.beginPath(); g.moveTo(0,0); g.lineTo(r,0); g.arc(r,r,r,-Math.PI/2,-Math.PI,true); g.closePath();
        g.fillStyle=t.isWater(x+dx,y+dy) ? '#5cbdee' : GREEN[t.lv(x+dx,y+dy)];
        g.fill(); g.restore();
      }
    }
    this.#things(g);
    this.draw();
  }

  #things(g) {
    const t = this.t;
    for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) if (t.road[t.at(x, y)]) { g.fillStyle = ROAD[t.road[t.at(x, y)]]; const bits = t.corners['road:'+t.at(x,y)];
      g.beginPath(); g.roundRect((x+.5)*K,(y+.5)*K,K,K,[1,2,4,8].map(bit=>bits & bit ? .46*K : 0)); g.fill(); }
    for (const i of t.items) {
      const [w, h] = i.size, X = (i.x + .5) * K, Y = (i.y + .5) * K, color = COLOR[i.color ?? 'green'];
      g.lineWidth = 1.5; g.strokeStyle = 'rgba(60,45,25,.65)';
      if (['tree', 'fruit', 'pine', 'bush', 'flower', 'crop'].includes(i.kind)) {
        const r = i.kind === 'tree' || i.kind === 'fruit' || i.kind === 'pine' ? .68 : i.kind === 'bush' ? .44 : .36;
        g.fillStyle = i.kind === 'pine' || (i.kind === 'tree' && color === COLOR.green) ? '#3d8a3a' : color;
        g.beginPath(); g.arc(X + K / 2, Y + K / 2, r * K, 0, 7); g.fill(); if (r > .5) g.stroke();
      } else if (i.kind === 'ramp' || i.kind === 'bridge') {
        g.fillStyle = i.kind === 'ramp' ? '#cfc6b1' : '#b98a56'; g.fillRect(X, Y, w * K, h * K); g.strokeRect(X, Y, w * K, h * K);
        g.beginPath(); for (let k = 1; k < 6; k++) { if ((i.turn ?? 0) % 2) { g.moveTo(X + w * K * k / 6, Y); g.lineTo(X + w * K * k / 6, Y + h * K); } else { g.moveTo(X, Y + h * K * k / 6); g.lineTo(X + w * K, Y + h * K * k / 6); } } g.stroke();
      } else {
        g.fillStyle = i.color ? color : '#c9b48c'; g.beginPath(); g.roundRect(X + 1, Y + 1, w * K - 2, h * K - 2, 5); g.fill(); g.stroke();
        if (w > 2) { g.beginPath(); g.moveTo(X + 3, Y + h * K / 2); g.lineTo(X + w * K - 3, Y + h * K / 2); g.stroke(); }
      }
    }
  }

  toMap(px, py) { return [this.x + (px - innerWidth / 2) / this.scale, this.y + (py - innerHeight / 2) / this.scale]; }
  zoom(by, px, py) {
    const [a, b] = this.toMap(px, py);
    this.scale = Math.min(60, Math.max(2, this.scale * by));
    const [c, d] = this.toMap(px, py);
    this.x += a - c; this.y += b - d;
    this.draw();
  }

  draw() {
    const { canvas, g, t, scale: s } = this, r = Math.min(2, devicePixelRatio);
    if (!t || canvas.hidden) return;
    if (canvas.width !== Math.round(innerWidth * r) || canvas.height !== Math.round(innerHeight * r)) { canvas.width = Math.round(innerWidth * r); canvas.height = Math.round(innerHeight * r); }
    g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = '#7cc7ea'; g.fillRect(0, 0, innerWidth, innerHeight);
    const ox = innerWidth / 2 - this.x * s, oy = innerHeight / 2 - this.y * s;
    g.imageSmoothingEnabled = s < K * 1.5;
    g.drawImage(this.base, ox, oy, t.W * s, t.H * s);
    const lines = (step, x0, y0, color) => {
      g.strokeStyle = color; g.lineWidth = 1; g.beginPath();
      for (let x = x0; x <= t.W; x += step) if (x >= 0) { g.moveTo(Math.round(ox + x * s) + .5, oy); g.lineTo(Math.round(ox + x * s) + .5, oy + t.H * s); }
      for (let y = y0; y <= t.H; y += step) if (y >= 0) { g.moveTo(ox, Math.round(oy + y * s) + .5); g.lineTo(ox + t.W * s, Math.round(oy + y * s) + .5); }
      g.stroke();
    };
    if (this.grid && s >= 7) lines(this.snap ?? 1, this.offset ?? 0, this.offset ?? 0, 'rgba(255,255,255,.28)');
    if (this.grid) {
      const [a,b] = t.origin.map(v=>v+.5);
      lines(CHUNK,a,b,'rgba(255,255,255,.85)');
      g.textAlign='left'; g.textBaseline='top'; g.font='bold 11px system-ui';
      for(let i=0;a+i*CHUNK<t.W;i++) for(let j=0;b+j*CHUNK<t.H;j++) {
        const X=ox+(a+i*CHUNK)*s+3, Y=oy+(b+j*CHUNK)*s+3;
        g.fillStyle='#173d3acc'; g.fillRect(X,Y,27,16);
        g.fillStyle='white'; g.fillText(regionName(i,j),X+3,Y+1);
      }
    }
    // Landmarks are drawn here, not in the picture of the map, because the pier reaches past its edge.
    g.strokeStyle = '#7d6544'; g.lineWidth = 2;
    for (const m of t.landmarks) { g.fillStyle = m.id === 'center' ? '#e6ddc8' : '#c89a63'; g.beginPath(); g.roundRect(ox + (m.x + .5) * s, oy + (m.y + .5) * s, m.width * s, m.height * s, Math.min(8, s)); g.fill(); g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#4a4634'; g.font = '600 12px ui-rounded,system-ui,sans-serif';
    for (const m of t.landmarks) if (s > 3.5) g.fillText(m.id === 'center' ? (s >= 9 ? 'Square · Luca Arbor' : 'Square') : 'Harbor', ox + (m.x + .5 + m.width / 2) * s, oy + (m.y + .5 + m.height / 2) * s);
    if (s >= 10) {
      g.font='600 11px system-ui'; g.textAlign='center'; g.textBaseline='middle';
      const labels={home:'Home',shop:'Shop',gallery:'Museum'};
      for(const i of t.items) if (labels[i.kind]) {
        const label=labels[i.kind], w=g.measureText(label).width+10;
        const x=ox+(i.x+.5+i.size[0]/2)*s, y=oy+(i.y+.5+i.size[1]/2)*s;
        g.fillStyle='#163b38d9'; g.beginPath(); g.roundRect(x-w/2,y-9,w,18,6); g.fill();
        g.fillStyle='white'; g.fillText(label,x,y);
      }
    }
    if (s >= 20 && !this.offset) {
      g.fillStyle = 'rgba(30,50,20,.6)'; g.font = `${Math.min(14, s * .45)}px system-ui`;
      const [a, b] = this.toMap(0, 0), [c, d] = this.toMap(innerWidth, innerHeight);
      for (let y = Math.max(0, b | 0); y < Math.min(t.H, d); y++) for (let x = Math.max(0, a | 0); x < Math.min(t.W, c); x++) if (!t.isBeach(x,y) && !t.owner.has(t.at(x,y))) g.fillText(t.lv(x, y) + 1, ox + (x + .5) * s, oy + (y + .5) * s);
    }
    this.overlay?.();
  }
}
