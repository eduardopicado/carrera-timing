// The automatic lane finder, on synthetic camera frames: a textured track,
// camera noise, and a car driven past once in each lane (one straight across,
// one at an angle). Also checks that a hand twitch in the corner is ignored.
//   node test/finder.test.js
const path = require('path');
const { LaneFinder } = require(path.join(__dirname, '..', 'lanes.js'));

const W = 320, H = 180, FPS = 30;
let seed = 3;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const tex = Array.from({ length: W * H }, () => 60 + rand() * 50);

// A frame (RGBA) with an optional red rectangle centred at (cx, cy).
function frame(car, blob) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, v = tex[y * W + x] + (rand() - 0.5) * 10;
    let r = v, g = v, b = v;
    if (car && Math.abs(x - car.x) < 18 && Math.abs(y - car.y) < 9) { r = 230; g = 30; b = 30; }
    if (blob && x < 30 && y < 25) { r = 220; g = 190; b = 160; }
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
  }
  return px;
}

function run(path, label, extra = []) {
  const f = new LaneFinder();
  let t = 0, out;
  const step = (car, blob) => { out = f.feed(frame(car, blob), W, H, t, 4); t += 1 / FPS; };
  for (let i = 0; i < 15; i++) step(null);          // empty track while it learns
  for (const e of extra) step(null, e);              // distractions
  for (let i = 0; i < 6; i++) step(null);
  for (const p of path) step(p);                      // the car goes past
  for (let i = 0; i < 6; i++) step(null);
  return out;
}

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; };

// Lane 1: straight across at y = 55.
const across = Array.from({ length: 24 }, (_, i) => ({ x: -10 + i * 15, y: 55 }));
let r = run(across, 'across');
check(r.state === 'found', `straight lane: ${r.state}`);
if (r.box) {
  const cy = (r.box.y + r.box.h / 2) * H, cx = (r.box.x + r.box.w / 2) * W;
  check(Math.abs(cy - 55) < 4, `box centred on the lane (y ${cy.toFixed(1)} vs 55)`);
  check(r.box.h * H > 18 && r.box.h * H < 60, `box spans the car's width (${(r.box.h * H).toFixed(0)} px for an 18 px car)`);
  check(Math.abs(cx - 160) < 20, `box near the middle of the picture (x ${cx.toFixed(0)})`);
}

// Lane 2: at an angle, lower in the picture.
const angled = Array.from({ length: 24 }, (_, i) => ({ x: 10 + i * 13, y: 120 + i * 1.2 }));
r = run(angled, 'angled');
check(r.state === 'found', `angled lane: ${r.state}`);
if (r.box) {
  const cy = (r.box.y + r.box.h / 2) * H, cx = (r.box.x + r.box.w / 2) * W;
  const expectY = 120 + ((cx - 10) / 13) * 1.2;
  check(Math.abs(cy - expectY) < 5, `box on the angled path (y ${cy.toFixed(1)} vs ${expectY.toFixed(1)})`);
}

// A hand twitch in the corner before the car must not become the lane.
r = run(across, 'twitch', [1, 1, 1]);
check(r.state === 'found' && Math.abs((r.box.y + r.box.h / 2) * H - 55) < 4, 'a brief blob in the corner is ignored');

// Nothing goes past: times out instead of guessing.
const f = new LaneFinder({ timeout: 2 });
let out; for (let i = 0; i < 90; i++) out = f.feed(frame(null), W, H, i / FPS, 4);
check(out.state === 'failed', `no car: ${out.state}`);

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
