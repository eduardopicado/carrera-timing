/*
 * LaneWatcher: spots a car crossing a box drawn over one lane in the camera
 * picture.
 *
 * Each frame it gets the colours of the pixels inside the box, as interleaved
 * R,G,B values. It keeps a picture of what the box normally shows and scores
 * each frame by how much the box differs from it. Colour matters: a red car on
 * grey track can have the same brightness as the track. Each channel is
 * compared after subtracting its average over the box, so the camera's
 * auto-exposure or a passing shadow doesn't look like a car.
 *
 * It is an explicit state machine (`state`):
 *
 *   learning → empty     first frame: it becomes the empty-track picture
 *   empty    → occupied  score ≥ trigger: LAP
 *   occupied → empty     score < 0.6 × trigger: the car went through
 *   occupied → parked    still there after 3 s
 *   parked   → leaving   the picture changes
 *   leaving  → empty     back to the empty track: the parked car drove off
 *   leaving  → parked    back to the parked picture: something went past it, LAP
 *   leaving  → parked    steady on a new picture for 1 s
 *
 * Each car is counted once per visit to the box: when it enters (empty →
 * occupied), or, if it was already in the box when timing started
 * (resetLaps), when it leaves. A car waiting on the grid with its nose in the
 * box is counted as it drives off at GO, and a car that stops in its box during
 * a race isn't counted again when it drives off. After each lap the lane is
 * locked for `minLap` seconds.
 *
 * Something that stays more than 3 s (a car that stopped, or a change in the
 * scene) is "parked": the watcher remembers the empty track and takes the
 * current picture as its reference. When the picture changes again it waits
 * to see what it settles to:
 *   - the empty track: the parked car drove off.
 *   - the parked picture again: a car went past whatever is parked there (a
 *     light that came on, a camera that moved, the edge of the other lane's
 *     car). That was a real pass, counted at the moment it started.
 *   - a new picture, steady for 1 s: the car moved within the box, or the
 *     light changed while it was parked. Park again on the new picture.
 */
const LANE_STATES = {
  learning: ['empty'],
  empty: ['occupied'],
  occupied: ['empty', 'parked'],
  parked: ['leaving'],
  leaving: ['empty', 'parked'],
};

class LaneWatcher {
  constructor(opts) {
    opts = opts || {};
    this.threshold = opts.threshold != null ? opts.threshold : 18; // mean colour difference, 0-255
    this.minLap = opts.minLap != null ? opts.minLap : 1.2;          // seconds
    this.learn = opts.learn != null ? opts.learn : 0.05;            // background update rate
    this.park = opts.park != null ? opts.park : 3;                  // seconds in the box before it counts as parked
    this.settle = opts.settle != null ? opts.settle : 1;            // seconds steady on a new picture to park again
    this.channels = opts.channels || 3;                             // values per pixel
    this.reset();
  }

  setOptions(opts) {
    if (opts.threshold != null) this.threshold = opts.threshold;
    if (opts.minLap != null) this.minLap = opts.minLap;
  }

  /** Start over, e.g. after the box moves. */
  reset() {
    this.state = 'learning';
    this.since = 0;          // when the current state began
    this.bg = null;          // reference picture: the empty track, or the parked picture
    this.emptyBg = null;     // the empty track, kept while parked
    this.steady = null;      // while leaving: the picture it may be settling on
    this.steadySince = 0;
    this.lastLap = -Infinity; // time of the last lap counted
    this.owed = false;       // something was in the box when timing started: count it when it leaves
    this.score = 0;          // difference from `bg` in the last frame
  }

  /**
   * Timing starts: forget the last lap but keep the learned background. A car
   * already in the box hasn't been counted yet, so it will be when it leaves.
   */
  resetLaps() {
    this.lastLap = -Infinity;
    this.owed = this.state === 'occupied' || this.parked;
  }

  /** True while something has been sitting in the box (parked or driving off). */
  get parked() {
    return this.state === 'parked' || this.state === 'leaving';
  }

  _go(to, t) {
    if (LANE_STATES[this.state].indexOf(to) < 0) {
      console.warn(`LaneWatcher: ${this.state} → ${to} is not allowed`);
      return;
    }
    this.state = to;
    this.since = t;
  }

  _means(a) {
    const c = this.channels, m = new Float64Array(c);
    for (let i = 0; i < a.length; i++) m[i % c] += a[i];
    const px = a.length / c;
    for (let k = 0; k < c; k++) m[k] = px ? m[k] / px : 0;
    return m;
  }

  /** Mean colour difference between two pictures, each with its channel averages removed. */
  _diff(px, ref, mc) {
    const n = px.length, c = this.channels, mr = this._means(ref);
    let diff = 0;
    for (let i = 0; i < n; i++) diff += Math.abs((px[i] - mc[i % c]) - (ref[i] - mr[i % c]));
    return diff / n;
  }

  _learn(px, rate) {
    const bg = this.bg;
    for (let i = 0; i < px.length; i++) bg[i] += (px[i] - bg[i]) * rate;
  }

  /** Counts a lap at time `at` unless the lane is still locked. */
  _lap(at) {
    if (at - this.lastLap < this.minLap) return false;
    this.lastLap = at;
    return true;
  }

  /** The car that was in the box when timing started is leaving: count it now. */
  _payOwed(at) {
    if (!this.owed) return false;
    this.owed = false;
    return this._lap(at);
  }

  /**
   * px: the pixels in the box (0-255), `channels` values per pixel, same size
   * every frame. t: frame time in seconds. Returns true when this frame
   * completes a lap; `lastLap` is the lap's time, which is earlier than `t`
   * when a pass is only recognised once it is over (leaving → parked: a car
   * went past something parked in the box).
   */
  process(px, t) {
    if (!this.bg || this.bg.length !== px.length) {
      this.state = 'learning';
      this.emptyBg = null; this.steady = null; this.owed = false;
      this.bg = Float32Array.from(px);
      this._go('empty', t);
      return false;
    }
    const mc = this._means(px);
    const score = this._diff(px, this.bg, mc);
    this.score = score;
    const on = score >= this.threshold, off = score < this.threshold * 0.6;

    switch (this.state) {
      case 'empty':
        if (on) { this._go('occupied', t); return this._lap(t); }
        this._learn(px, this.learn);
        return false;

      case 'occupied':                     // the reference stays frozen on the empty track
        if (off) { this._go('empty', t); return this._payOwed(t); }
        if (t - this.since > this.park) {
          this.emptyBg = this.bg;
          this.bg = Float32Array.from(px);
          this._go('parked', t);
        }
        return false;

      case 'parked':
        if (on) { this._go('leaving', t); return this._payOwed(t); }
        this._learn(px, this.learn);
        return false;

      case 'leaving': {
        const toEmpty = this._diff(px, this.emptyBg, mc);
        if (toEmpty < this.threshold * 0.6 && toEmpty <= score) {
          this.bg = this.emptyBg; this.emptyBg = null; this.steady = null;
          this._go('empty', t);
          return this._payOwed(t);         // the parked car drove off: counted already, unless owed
        }
        if (off) {                         // back to the parked picture: something went past it
          this.steady = null; this.owed = false;
          const at = this.since;
          this._go('parked', t);
          return this._lap(at);            // locked out if it was counted as it started (owed)
        }
        if (!this.steady || this._diff(px, this.steady, mc) >= this.threshold * 0.6) {
          this.steady = Float32Array.from(px);
          this.steadySince = t;
        } else if (t - this.steadySince >= this.settle) {
          this.bg = Float32Array.from(px); this.steady = null;
          this._go('parked', t);
        }
        return false;
      }
    }
    return false;
  }
}

/*
 * LaneFinder: places a lane box automatically. Drive one car past the camera;
 * it learns the empty track, follows the moving car, fits a line through its
 * path, and puts a box across that path near the middle of the picture.
 * Works with any track decoration because it only looks at what moves.
 *
 * feed(px, w, h, t, stride): px are the frame's pixels (stride 4 for RGBA
 * ImageData, 3 for RGB), w × h, t in seconds. Returns
 * { state: 'learning' | 'waiting' | 'tracking' | 'found' | 'failed', box?, trail }.
 * box is normalised to the picture: { x, y, w, h } from 0 to 1.
 */
class LaneFinder {
  constructor(opts) {
    opts = opts || {};
    this.diff = opts.diff || 60;              // summed RGB difference that counts as "changed"
    this.learnFrames = opts.learnFrames || 12;
    this.timeout = opts.timeout || 30;        // seconds without a usable pass
    this.step = opts.step || 2;               // sample every 2nd pixel
    this.reset();
  }

  reset() {
    this.bg = null; this.n = 0; this.state = 'learning';
    this.trail = []; this.heat = []; this.quiet = 0; this.t0 = null;
  }

  _sample(px, w, h, stride) {
    const s = this.step, cw = Math.floor(w / s), ch = Math.floor(h / s), out = new Float32Array(cw * ch * 3);
    for (let y = 0, k = 0; y < ch; y++) for (let x = 0; x < cw; x++, k += 3) {
      const i = ((y * s) * w + x * s) * stride;
      out[k] = px[i]; out[k + 1] = px[i + 1]; out[k + 2] = px[i + 2];
    }
    return { f: out, cw, ch };
  }

  feed(px, w, h, t, stride) {
    if (this.state === 'found' || this.state === 'failed') return this._out();
    if (this.t0 == null) this.t0 = t;
    const { f, cw, ch } = this._sample(px, w, h, stride || 4);
    this.cw = cw; this.ch = ch;
    if (!this.bg || this.bg.length !== f.length) { this.bg = Float32Array.from(f); this.n = 1; return this._out(); }
    if (this.state === 'learning') {
      for (let i = 0; i < f.length; i++) this.bg[i] += (f[i] - this.bg[i]) / (this.n + 1);
      if (++this.n >= this.learnFrames) this.state = 'waiting';
      return this._out();
    }
    // What changed since the empty track?
    let cnt = 0, sx = 0, sy = 0;
    const changed = [];
    for (let p = 0, k = 0; p < cw * ch; p++, k += 3) {
      const d = Math.abs(f[k] - this.bg[k]) + Math.abs(f[k + 1] - this.bg[k + 1]) + Math.abs(f[k + 2] - this.bg[k + 2]);
      if (d > this.diff) { cnt++; const x = p % cw, y = (p / cw) | 0; sx += x; sy += y; changed.push(p); }
    }
    const minPix = Math.max(6, cw * ch * 0.002), maxPix = cw * ch * 0.25;
    if (cnt >= minPix && cnt <= maxPix) {
      this.state = 'tracking'; this.quiet = 0;
      this.trail.push({ x: sx / cnt / cw, y: sy / cnt / ch, t });
      for (const p of changed) this.heat.push(p);
    } else {
      if (cnt > maxPix) this.trail = [];            // a hand or the camera moved: start over
      if (this.state === 'tracking' && ++this.quiet >= 4) this._finish();
      if (this.state === 'waiting' && cnt < minPix) {   // follow slow light changes while nothing moves
        for (let i = 0; i < f.length; i++) this.bg[i] += (f[i] - this.bg[i]) * 0.05;
      }
    }
    if (this.state !== 'found' && t - this.t0 > this.timeout) this.state = 'failed';
    return this._out();
  }

  _finish() {
    const tr = this.trail;
    const fail = () => { this.state = 'waiting'; this.trail = []; this.heat = []; };
    if (tr.length < 3) return fail();
    // Line through the path (principal axis of the car's positions).
    let mx = 0, my = 0;
    for (const p of tr) { mx += p.x; my += p.y; }
    mx /= tr.length; my /= tr.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of tr) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), dx = Math.cos(ang), dy = Math.sin(ang);
    const along = tr.map((p) => (p.x - mx) * dx + (p.y - my) * dy);
    const span = Math.max(...along) - Math.min(...along);
    if (span < 0.3) return fail();                   // too short to be a car going past
    // How wide the lane is: spread of the changed pixels across the path.
    const cw = this.cw, ch = this.ch, dist = [];
    for (const p of this.heat) {
      const x = (p % cw) / cw, y = ((p / cw) | 0) / ch;
      dist.push(Math.abs(-(x - mx) * dy + (y - my) * dx));
    }
    dist.sort((a, b) => a - b);
    const half = Math.min(0.2, Math.max(0.02, dist[Math.floor(dist.length * 0.98)] || 0.05));   // near-full spread: the car's edges
    // Box centre: the point on the path nearest the middle of the picture.
    let u = (0.5 - mx) * dx + (0.5 - my) * dy;
    u = Math.max(Math.min(...along) + 0.1, Math.min(Math.max(...along) - 0.1, u));
    const cx = mx + u * dx, cy = my + u * dy;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const thin = 0.05, wide = half * 3;     // the car's width plus half again, so a car a little off-centre still crosses it
    const box = horizontal ? { x: cx - thin / 2, y: cy - wide / 2, w: thin, h: wide } : { x: cx - wide / 2, y: cy - thin / 2, w: wide, h: thin };
    box.x = Math.max(0, Math.min(1 - box.w, box.x)); box.y = Math.max(0, Math.min(1 - box.h, box.y));
    box.w = Math.min(box.w, 1); box.h = Math.min(box.h, 1);
    this.box = box;
    this.state = 'found';
  }

  _out() { return { state: this.state, box: this.box, trail: this.trail }; }
}

/*
 * TrackFinder: finds both lanes in a single picture of the track, no driving
 * needed. Each lane's slot has a steel rail either side: four long, bright,
 * parallel lines on black plastic. For each candidate angle it adds up
 * brightness along lines at that angle; when the angle matches, the rails
 * stand out as four sharp bright peaks in two pairs with the same spacing.
 * The busy START/FINISH pattern in the strip between the lanes then gives
 * the position along the track. Returns null when it isn't confident.
 *
 * TrackFinder.find(px, w, h, stride) -> { lanes: [box, box], angle, line } where
 * each box is { x, y, w, h } from 0 to 1, lane 1 first (the top or left one).
 */
const TrackFinder = {
  find(px, w, h, stride) {
    stride = stride || 4;
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += stride) g[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
    let best = null;
    const tryAngle = (deg) => {
      const r = TrackFinder._rails(g, w, h, deg * Math.PI / 180);
      if (r && (!best || r.score > best.score)) best = Object.assign(r, { deg });
    };
    for (const base of [0, 90]) for (let a = -24; a <= 24; a += 2) tryAngle(base + a);
    if (!best) return null;
    for (let a = -1.5; a <= 1.5; a += 0.5) if (a) tryAngle(best.deg + a);
    return TrackFinder._boxes(g, w, h, best);
  },

  // Brightness profile across the lanes at angle th, and the best set of four rails in it.
  _rails(g, w, h, th) {
    const c = Math.cos(th), s = Math.sin(th);
    const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => -x * s + y * c);
    const s0 = Math.floor(Math.min(...corners)), n = Math.ceil(Math.max(...corners)) - s0 + 1;
    const sum = new Float32Array(n), cnt = new Float32Array(n);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const k = Math.round(-x * s + y * c) - s0;
      sum[k] += g[y * w + x]; cnt[k]++;
    }
    const maxCnt = Math.max(...cnt), P = new Float32Array(n);
    for (let k = 0; k < n; k++) P[k] = cnt[k] > maxCnt * 0.35 ? sum[k] / cnt[k] : NaN;
    const R = new Float32Array(n), K = 3;
    for (let k = K; k < n - K; k++) {
      const v = P[k] - (P[k - K] + P[k + K]) / 2;
      R[k] = isNaN(v) ? 0 : v;
    }
    const absR = Array.from(R).filter((v) => v).map(Math.abs).sort((a, b) => a - b);
    const noise = absR.length ? absR[absR.length >> 1] : 1;
    const peaks = [];
    for (let k = 2; k < n - 2; k++) if (R[k] > 0 && R[k] >= R[k - 1] && R[k] >= R[k + 1] && R[k] >= R[k - 2] && R[k] >= R[k + 2]) peaks.push(k);
    peaks.sort((a, b) => R[b] - R[a]);
    const top = peaks.slice(0, 10).sort((a, b) => a - b);
    const span = n, minStrength = Math.max(6, noise * 4);
    let best = null;
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++)
      for (let k = j + 1; k < top.length; k++) for (let l = k + 1; l < top.length; l++) {
        const [a, b, cc, d] = [top[i], top[j], top[k], top[l]];
        const g1 = b - a, g2 = d - cc, gm = cc - b, gmax = Math.max(g1, g2);
        if (g1 < 4 || g2 < 4 || gmax > span * 0.15) continue;
        if (Math.abs(g1 - g2) > 0.35 * gmax) continue;
        if (gm < 2 * gmax || gm > 10 * gmax) continue;
        const str = [a, b, cc, d].map((q) => R[q]);
        if (Math.min(...str) < minStrength) continue;
        // the slot between each pair of rails is darker than the rails
        const dark1 = Math.min(P[a], P[b]) - P[Math.round((a + b) / 2)];
        const dark2 = Math.min(P[cc], P[d]) - P[Math.round((cc + d) / 2)];
        if (!(dark1 > 8 && dark2 > 8)) continue;
        const score = (str[0] + str[1] + str[2] + str[3]) * (1 - Math.abs(g1 - g2) / gmax);
        if (!best || score > best.score) best = { score, rails: [a + s0, b + s0, cc + s0, d + s0], th };
      }
    return best;
  },

  _boxes(g, w, h, r) {
    const th = r.th, c = Math.cos(th), s = Math.sin(th);
    const [a, b, cc, d] = r.rails, gap = ((b - a) + (d - cc)) / 2;
    // Where the START/FINISH pattern is: most edges along the strip between the lanes.
    const lo = b + 0.25 * (cc - b), hi = cc - 0.25 * (cc - b);
    const ts = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => x * c + y * s);
    const t0 = Math.floor(Math.min(...ts)), nt = Math.ceil(Math.max(...ts)) - t0 + 1;
    const E = new Float32Array(nt), N = new Float32Array(nt);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const sv = -x * s + y * c;
      if (sv < lo || sv > hi) continue;
      const p = y * w + x, k = Math.round(x * c + y * s) - t0;
      E[k] += Math.abs(g[p + 1] - g[p]) + Math.abs(g[p + w] - g[p]); N[k]++;
    }
    const win = Math.max(3, Math.round(nt * 0.03)), sm = new Float32Array(nt);
    for (let k = 0; k < nt; k++) { let e = 0, m = 0; for (let q = Math.max(0, k - win); q <= Math.min(nt - 1, k + win); q++) { e += E[q]; m += N[q]; } sm[k] = m > 5 ? e / m : 0; }
    const vals = Array.from(sm).filter((v) => v > 0).sort((x, y) => x - y);
    const med = vals.length ? vals[vals.length >> 1] : 0;
    let kBest = -1, vBest = 0;
    for (let k = 0; k < nt; k++) if (sm[k] > vBest) { vBest = sm[k]; kBest = k; }
    const tLine = kBest >= 0 && vBest > med * 1.8 ? kBest + t0 : (w / 2) * c + (h / 2) * s;   // else the middle of the picture
    const half = 1.8 * gap;
    const horizontal = Math.abs(c) >= Math.abs(s);
    const lanes = [(a + b) / 2, (cc + d) / 2].map((sl) => {
      const cx = tLine * c - sl * s, cy = tLine * s + sl * c;
      const along = 0.05 * (horizontal ? w : h);
      const bw = horizontal ? along : 2 * half, bh = horizontal ? 2 * half : along;
      const box = { x: (cx - bw / 2) / w, y: (cy - bh / 2) / h, w: bw / w, h: bh / h };
      box.x = Math.max(0, Math.min(1 - box.w, box.x)); box.y = Math.max(0, Math.min(1 - box.h, box.y));
      return { box, cx: cx / w, cy: cy / h };
    }).sort((p, q) => (horizontal ? p.cy - q.cy : p.cx - q.cx));
    return { lanes: lanes.map((l) => l.box), angle: r.deg, line: vBest > med * 1.8, score: r.score };
  },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = LaneWatcher;
  module.exports.LaneWatcher = LaneWatcher;
  module.exports.LANE_STATES = LANE_STATES;
  module.exports.LaneFinder = LaneFinder;
  module.exports.TrackFinder = TrackFinder;
}
