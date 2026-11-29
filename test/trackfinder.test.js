// Finding both lanes from one picture of the track (TrackFinder in lanes.js).
// Draws a synthetic start/finish straight: wood-grain floor, black track with
// four steel rails (two per lane slot), white checks in the middle strip;
// checks the boxes land on each lane at the checks, straight, turned 90° and
// tilted. A picture with no track must give "not found", not a guess.
//   node test/trackfinder.test.js
const path = require('path');
const { TrackFinder } = require(path.join(__dirname, '..', 'lanes.js'));

const W = 320, H = 240;
let seed = 5;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// Track coordinates: u along the track, v across it (pixels). Lane slots at v = ±34.
function scene(deg, withTrack = true) {
  const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - W / 2, dy = y - H / 2, u = dx * c + dy * s, v = -dx * s + dy * c;
    let g = 150 + 25 * Math.sin(x * 0.05 + Math.sin(y * 0.02) * 3) + (rand() - 0.5) * 16;     // wood grain
    if (withTrack && Math.abs(v) < 72) {
      g = 28 + (rand() - 0.5) * 8;                                                               // black plastic
      for (const slot of [-34, 34]) {
        if (Math.abs(v - slot) < 2) g = 10;                                                     // the slot
        if (Math.abs(Math.abs(v - slot) - 7) < 1.3) g = 205 + (rand() - 0.5) * 20;              // steel rails
      }
      if (Math.abs(v) < 22 && u > 40 && u < 60 && ((Math.floor(u / 5) + Math.floor(v / 5)) & 1)) g = 235;   // checks
    }
    const i = (y * W + x) * 4; px[i] = g; px[i + 1] = g * 0.98; px[i + 2] = g * 0.95; px[i + 3] = 255;
  }
  return px;
}
// Where a track point (u, v) lands in the picture, as 0..1.
const at = (deg, u, v) => { const th = deg * Math.PI / 180; return [(W / 2 + u * Math.cos(th) - v * Math.sin(th)) / W, (H / 2 + u * Math.sin(th) + v * Math.cos(th)) / H]; };

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
for (const deg of [0, 90, 10, -8]) {
  const r = TrackFinder.find(scene(deg), W, H, 4);
  if (!check(!!r, `track at ${deg}°: found`)) continue;
  check(Math.abs(((r.angle % 180) + 180) % 180 - ((deg % 180) + 180) % 180) <= 2, `  angle ${r.angle}° (true ${deg}°)`);
  check(r.line, '  found the START/FINISH checks');
  const want = [at(deg, 50, -34), at(deg, 50, 34)].sort((p, q) => (Math.abs(deg) < 45 ? p[1] - q[1] : p[0] - q[0]));
  r.lanes.forEach((b, i) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const err = Math.hypot((cx - want[i][0]) * W, (cy - want[i][1]) * H);
    check(err < 10, `  lane ${i + 1} box centre ${err.toFixed(1)} px from the lane at the checks`);
  });
}
check(TrackFinder.find(scene(0, false), W, H, 4) === null, 'no track in the picture: not found');
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
