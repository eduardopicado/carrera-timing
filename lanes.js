/*
 * LaneWatcher: spots a car crossing a box drawn over one lane in the camera
 * picture.
 *
 * Each frame it gets the colours of the pixels inside the box, as interleaved
 * R,G,B values. It keeps a slowly updated picture of the empty track and
 * scores each frame by how much the box differs from it. Colour matters: a red
 * car on grey track can have the same brightness as the track. Each channel is
 * compared after subtracting its average over the box, so the camera's
 * auto-exposure or a passing shadow doesn't look like a car. A lap is the
 * moment the score first goes over `threshold`, then the lane is locked for
 * `minLap` seconds.
 */
class LaneWatcher {
  constructor(opts) {
    opts = opts || {};
    this.threshold = opts.threshold != null ? opts.threshold : 18; // mean colour difference, 0-255
    this.minLap = opts.minLap != null ? opts.minLap : 1.2;          // seconds
    this.learn = opts.learn != null ? opts.learn : 0.05;            // background update rate
    this.channels = opts.channels || 3;                             // values per pixel
    this.bg = null;
    this.present = false;
    this.presentSince = 0;
    this.lastLap = -Infinity;
    this.score = 0;
  }

  setOptions(opts) {
    if (opts.threshold != null) this.threshold = opts.threshold;
    if (opts.minLap != null) this.minLap = opts.minLap;
  }

  /** Start over, e.g. after the box moves. */
  reset() {
    this.bg = null;
    this.present = false;
    this.lastLap = -Infinity;
  }

  /** Forget the last lap but keep the learned background. */
  resetLaps() {
    this.lastLap = -Infinity;
  }

  _means(a) {
    const c = this.channels, m = new Float64Array(c);
    for (let i = 0; i < a.length; i++) m[i % c] += a[i];
    const px = a.length / c;
    for (let k = 0; k < c; k++) m[k] = px ? m[k] / px : 0;
    return m;
  }

  /**
   * px: the pixels in the box (0-255), `channels` values per pixel, same size
   * every frame. t: frame time in seconds. Returns true when this frame is a
   * new lap.
   */
  process(px, t) {
    const n = px.length, c = this.channels;
    if (!this.bg || this.bg.length !== n) {
      this.bg = Float32Array.from(px);
      this.present = false;
      return false;
    }
    const mc = this._means(px), mb = this._means(this.bg);
    let diff = 0;
    for (let i = 0; i < n; i++) diff += Math.abs((px[i] - mc[i % c]) - (this.bg[i] - mb[i % c]));
    const score = diff / n;
    this.score = score;

    let lap = false;
    if (score >= this.threshold) {
      if (!this.present) {
        this.present = true;
        this.presentSince = t;
        if (t - this.lastLap >= this.minLap) {
          this.lastLap = t;
          lap = true;
        }
      }
    } else if (score < this.threshold * 0.6) {
      this.present = false;  // hysteresis: must clearly leave before it can count again
    }

    // Learn the empty track. Freeze while something is in the box, unless it
    // stays for more than 3 s (a parked car or a change in the scene).
    const rate = !this.present ? this.learn : (t - this.presentSince > 3 ? 0.2 : 0);
    if (rate > 0) {
      const bg = this.bg;
      for (let i = 0; i < n; i++) bg[i] += (px[i] - bg[i]) * rate;
    }
    return lap;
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

if (typeof module !== 'undefined' && module.exports) { module.exports = LaneWatcher; module.exports.LaneWatcher = LaneWatcher; module.exports.LaneFinder = LaneFinder; }
