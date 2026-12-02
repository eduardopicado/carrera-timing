// Synthetic checks for the camera lane watcher (lanes.js): a textured grey
// track, a red car with the same brightness as the track, camera noise and
// auto-exposure drift. Cars pass through the box, stop in it, wait in it on
// the grid, and a lamp changes the picture.
//   node test/lanes.test.js
const path = require('path');
const LaneWatcher = require(path.join(__dirname, '..', 'lanes.js'));
const { LANE_STATES } = LaneWatcher;

const W = 24, H = 12, FPS = 30, FRAME = 1 / FPS;
let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
const near = (laps, want, tol = 2 * FRAME) => laps.length === want.length && laps.every((t, i) => Math.abs(t - want[i]) <= tol);
const show = (laps) => '[' + laps.map((t) => t.toFixed(2)).join(', ') + ']';

// A transition the table doesn't allow is reported with console.warn.
const warnings = [];
console.warn = (m) => warnings.push(m);

let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const track = Array.from({ length: W * H }, () => 70 + rand() * 40);

// Where things are at time t. Each segment moves an object's left edge from x0
// to x1 between `from` and `to`; outside every segment it isn't in the picture.
const pass = (p) => [{ from: p, to: p + 0.15, x0: -10, x1: W }];
const park = (arrive, leave) => [
  { from: arrive, to: arrive + 0.1, x0: -10, x1: 7 },
  { from: arrive + 0.1, to: leave, x0: 7, x1: 7 },
  { from: leave, to: leave + 0.3, x0: 7, x1: W },
];
function xAt(plan, t) {
  for (const s of plan) if (t >= s.from && t < s.to) return Math.floor(s.x0 + (s.x1 - s.x0) * (t - s.from) / (s.to - s.from));
  return null;
}

function frame(t, scene) {
  const exposure = 1 + 0.25 * Math.sin(t / 3);                       // slow auto-exposure drift
  const shadow = scene.shadow && t > scene.shadow[0] && t < scene.shadow[1] ? -30 : 0;
  const lamp = scene.lamp != null && t >= scene.lamp && !(scene.lampOff != null && t >= scene.lampOff);
  const carX = xAt(scene.car || [], t), otherX = xAt(scene.other || [], t);
  const g = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = track[y * W + x];
    let rgb = [v, v, v];
    // Pure red at 300 has grey level 0.299 * 300 = 90: the same as the track.
    if (carX != null && x >= carX && x < carX + 10 && y > 2 && y < 10) rgb = [300, 0, 0];
    if (otherX != null && x >= otherX && x < otherX + 12 && y < 6) rgb = [0, 40, 220];
    for (let k = 0; k < 3; k++) {
      const light = lamp && x < W / 2 ? 50 : 0;                        // a lamp lights half the box
      g[(y * W + x) * 3 + k] = Math.max(0, Math.min(255, rgb[k] * exposure + shadow + light + (rand() - 0.5) * 8));
    }
  }
  return g;
}

/** Runs a scene; laps are the lap times the watcher reports, after the last resetLaps. */
const visited = new Set(), moves = new Set();
function run(scene) {
  const w = new LaneWatcher();
  let laps = [], prev = w.state;
  visited.add(prev);
  for (let f = 0; f < scene.seconds * FPS; f++) {
    const t = f * FRAME + 0.5;
    if (scene.start != null && t >= scene.start && t - FRAME < scene.start) { w.resetLaps(); laps = []; }
    if (w.process(frame(t, scene), t)) laps.push(w.lastLap);
    if (w.state !== prev) { moves.add(prev + ' → ' + w.state); visited.add(w.state); prev = w.state; }
  }
  return { laps, w };
}

// 1. Passes every 2.5 s, through auto-exposure drift and a shadow.
{
  const passes = Array.from({ length: 12 }, (_, k) => 2.5 * (k + 1));
  const { laps } = run({ seconds: 30, car: passes.flatMap(pass), shadow: [12, 14] });
  const gaps = laps.slice(1).map((t, i) => t - laps[i]);
  check(laps.length === 12 && gaps.every((g) => Math.abs(g - 2.5) < 1.5 * FRAME),
    `a car passing every 2.5 s gives 12 laps 2.5 s apart (got ${laps.length}, gaps ${gaps.map((g) => g.toFixed(3)).join(' ')})`);
}

// 2. The bug from the audit: a car stops in its box, then drives off.
{
  const { laps, w } = run({ seconds: 9, car: park(1, 6) });
  check(near(laps, [1]), `a car that stops in its box for 5 s and drives off is counted once, as it arrives ${show(laps)}`);
  check(w.state === 'empty', `the box is empty again afterwards (${w.state})`);
}

// 3. Racing carries on normally after a stop.
{
  const car = [...pass(1), ...pass(3.5), ...park(6, 11), ...pass(13.5), ...pass(16), ...pass(18.5)];
  const { laps } = run({ seconds: 20, car });
  check(near(laps, [1, 3.5, 6, 13.5, 16, 18.5]), `after a stop in the box, the next passes count as usual ${show(laps)}`);
}

// 4. Grid start: the car waits in its box, Start is pressed, it drives off at GO.
{
  const { laps } = run({ seconds: 14, car: [...park(1, 8), ...pass(10.5), ...pass(13)], start: 5 });
  check(near(laps, [8, 10.5, 13]), `a car waiting in its box when timing starts is counted as it drives off ${show(laps)}`);
  check(laps[0] - 8 <= 2 * FRAME, `…the moment it starts to move, not once it is clear, so a jump start shows at once (+${(laps[0] - 8).toFixed(3)} s)`);
}

// 5. The same with the car put in its box only just before Start (not parked yet).
{
  const { laps } = run({ seconds: 7, car: [...park(1, 3), ...pass(5.5)], start: 2 });
  check(laps.length === 2 && laps[0] >= 3 && laps[0] <= 3.35 && Math.abs(laps[1] - 5.5) <= 2 * FRAME,
    `a car put in its box 1 s before Start is counted as it leaves ${show(laps)}`);
}

// 6. A lamp comes on during a race. The change itself looks like a car (one
// extra lap, and the pass during the next 3 s is missed, as before). Once the
// new picture is parked, every pass counts again, timed from when it started.
{
  const passes = [1, 3.5, 6, 8.5, 11, 13.5, 16];
  const { laps, w } = run({ seconds: 17, car: passes.flatMap(pass), lamp: 5 });
  const after = laps.filter((t) => t > 7.8);
  check(near(after, [8.5, 11, 13.5, 16]), `after a lamp comes on mid-race, the passes count again from the next one ${show(laps)}`);
  check(w.state === 'parked', `…against the lit picture, kept as parked (${w.state})`);
}

// 7. The lamp comes on while a car is parked, then the car drives off.
{
  const { laps } = run({ seconds: 19, car: [...park(2, 10), ...pass(13), ...pass(15.5), ...pass(18)], lamp: 6 });
  check(near(laps, [2, 13, 15.5, 18]), `a lamp coming on while a car is parked adds no lap, and the passes after count ${show(laps)}`);
}

// 8. The lamp goes off again: back to the empty track it learned first.
{
  const { laps, w } = run({ seconds: 16, car: [...pass(1), ...pass(10), ...pass(12.5), ...pass(15)], lamp: 3, lampOff: 8 });
  check(w.state === 'empty' && near(laps.filter((t) => t > 9), [10, 12.5, 15]), `when the lamp goes off again the box is empty and passes count ${show(laps)} (${w.state})`);
}

// 9. Something brushes past a parked car (the edge of the other lane's car).
{
  const { laps } = run({ seconds: 12, car: park(1, 9), other: pass(6) });
  check(!laps.some((t) => t > 8.5), `after something brushes past a parked car, the car driving off still isn't counted ${show(laps)}`);
}

// 10. Reset and a box of a different size start over without losing the lockout.
{
  const w = new LaneWatcher();
  for (let f = 0; f < 30; f++) w.process(frame(f * FRAME, {}), f * FRAME);
  w.lastLap = 0.9;
  w.process(new Float32Array(10 * 6 * 3).fill(90), 1);
  check(w.state === 'empty' && w.lastLap === 0.9, `a box of a new size relearns the track and keeps the lap lockout (${w.state})`);
  w.reset();
  check(w.state === 'learning' && w.lastLap === -Infinity, 'reset() starts over from learning');
}

check(Object.keys(LANE_STATES).every((s) => visited.has(s)), `every state was exercised (${[...visited].join(', ')})`);
check([...moves].every((m) => { const [a, b] = m.split(' → '); return LANE_STATES[a].includes(b); }), `every move made is in the table (${[...moves].join('; ')})`);
check(warnings.length === 0, `no refused moves ${warnings.length ? warnings.join('; ') : ''}`);

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
