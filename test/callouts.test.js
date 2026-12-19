// Race callouts (callouts.js): which moments get a line, and the voice's turn-taking.
//   node test/callouts.test.js
const path = require('path');
const { RaceCaller, CalloutVoice, CALLOUT_RANK, CALLOUT_LEVELS, CALLOUT_WORDS, raceLeader, spokenTime } = require(path.join(__dirname, '..', 'callouts.js'));

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };

// A race as the app keeps it: passes per lane, laps between them, trimmed at the race length.
function sim({ n = 2, race = 0, fromGo = true, level = 'key' } = {}) {
  const lanes = [0, 1].map(() => ({ passes: [], laps: [], finished: false, total: null }));
  const caller = new RaceCaller(level), said = [];
  const board = (now) => ({ n, race, now, fromGo, lanes });
  const note = (t, line) => { if (line) said.push({ t, type: line.type, lane: line.lane, text: line.text, queue: line.queue }); return line; };
  return {
    caller, lanes, said,
    cross(i, t) {
      const lane = lanes[i];
      if (lane.finished) return null;
      lane.passes.push(t);
      lane.laps = lane.passes.slice(1).map((x, k) => x - lane.passes[k]);
      if (race && lane.laps.length >= race) { lane.finished = true; lane.total = t - (fromGo ? 0 : lane.passes[0]); }
      return lane.laps.length ? note(t, caller.lap(board(t), i)) : null;
    },
    check(t) { return note(t, caller.check(board(t))); },
    // Drive a lane round at the given lap times, starting at t0. Returns its crossing times.
    plan(t0, laps) { const ts = [t0]; laps.forEach((l) => ts.push(ts[ts.length - 1] + l)); return ts; },
  };
}
// Run both lanes' crossings in time order.
function run(s, plans) {
  const all = [];
  plans.forEach((ts, i) => ts.forEach((t) => all.push([t, i])));
  all.sort((a, b) => a[0] - b[0]).forEach(([t, i]) => s.cross(i, t));
}
const types = (said) => said.map((x) => x.type);
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// --- who leads ---
{
  const lanes = [{ passes: [1, 3.5] }, { passes: [0.9, 3.6] }];
  check(raceLeader({ n: 2, lanes }) === 0, 'equal crossings: the lane that got there first leads');
  check(raceLeader({ n: 2, lanes }, [2, 1]) === 0 && raceLeader({ n: 2, lanes }, [1, 2]) === 1, 'more crossings leads');
  check(raceLeader({ n: 2, lanes: [{ passes: [] }, { passes: [] }] }) === null, 'nobody leads before anyone crosses');
}

// --- an overtake in a 10-lap race ---
{
  const s = sim({ race: 10 });
  // Lane 1 steady at 2.50. Lane 2 starts a little slower, then finds pace and passes on lap 5.
  const a = s.plan(0.10, Array(10).fill(2.5));
  const b = s.plan(0.05, [2.62, 2.60, 2.55, 2.30, 2.28, 2.27, 2.40, 2.40, 2.40, 2.40]);
  run(s, [a, b]);
  const leads = s.said.filter((x) => x.type === 'lead');
  console.log('   overtake:', s.said.map((x) => `${x.t.toFixed(2)} ${x.text}`).join(' | '));
  check(leads.length === 1 && leads[0].lane === 1 && /^Lane 2 /.test(leads[0].text), `Lane 2 passing gets one lead line (${leads.map((x) => x.text).join(', ')})`);
  check(!s.said.some((x) => x.type === 'lead' && x.t < 3), 'the start order settling on lap 1 is not a lead change');
  const last = s.said.filter((x) => x.type === 'lastLap');
  check(last.length === 1 && last[0].lane === 1 && /Lane 2/.test(last[0].text), `one last-lap line, for the leader (${last.map((x) => x.text)})`);
  const fin = s.said.filter((x) => x.type === 'finish');
  check(fin.length === 2 && fin[0].lane === 1 && /wins|win/.test(fin[0].text), `Lane 2 crosses first and wins (${fin.map((x) => x.text).join(' / ')})`);
  const margin = s.lanes[0].total - s.lanes[1].total;
  check(fin[1] && fin[1].lane === 0 && fin[1].text.includes(spokenTime(margin, true)), `Lane 1 is second, with the margin (${margin.toFixed(2)} s): "${fin[1] && fin[1].text}"`);
  check(!types(s.said).some((t) => ['closing', 'charge', 'toGo', 'back'].includes(t)), 'key moments leave out the chatty lines');
}

// --- a photo finish ---
{
  const s = sim({ race: 5 });
  run(s, [s.plan(0, [2.5, 2.5, 2.5, 2.5, 2.5]), s.plan(0.02, [2.5, 2.5, 2.5, 2.5, 2.52])]);
  const fin = s.said.filter((x) => x.type === 'finish');
  check(fin.length === 2 && /Lane 1/.test(fin[0].text) && /whisker|hair/.test(fin[1].text), `under 0.1 s: "${fin.map((x) => x.text).join(' / ')}"`);
}

// --- straight-away start: each lane's time runs from its own first crossing ---
{
  const s = sim({ race: 5, fromGo: false });
  // Lane 1 is home first, but Lane 2 started 1 s later and its time is better.
  run(s, [s.plan(0, Array(5).fill(2.6)), s.plan(1.0, Array(5).fill(2.45))]);
  const fin = s.said.filter((x) => x.type === 'finish');
  console.log('   no GO:', fin.map((x) => x.text).join(' / '));
  check(fin.length === 2 && /is home|finishes in/.test(fin[0].text), 'the first lane home is not called the winner while the other can still beat its time');
  check(fin[1] && /^Lane 2 /.test(fin[1].text) && /wins|takes it/.test(fin[1].text) && fin[1].text.includes('0.75 seconds'), 'once both are home, the better time wins, by the difference');
  // …unless the other lane has already been out longer than the winner's time.
  const s2 = sim({ race: 5, fromGo: false });
  run(s2, [s2.plan(0, Array(5).fill(2.4)), s2.plan(-0.2, Array(5).fill(3.2))]);
  const f2 = s2.said.filter((x) => x.type === 'finish');
  check(f2.length === 2 && /wins|win/.test(f2[0].text) && /second/.test(f2[1].text), `a lane that can't be beaten any more wins at once (${f2.map((x) => x.text).join(' / ')})`);
}

// --- one car ---
{
  const s = sim({ n: 1, race: 5 });
  run(s, [s.plan(0, [2.6, 2.5, 2.55, 2.45, 2.5])]);
  console.log('   one car:', s.said.map((x) => x.text).join(' | '));
  check(s.said.some((x) => x.type === 'lastLap' && /^Last lap/.test(x.text)), 'one car: last lap');
  check(s.said.some((x) => x.type === 'finish' && /5 laps in 12\.6 seconds/.test(x.text)), 'one car: the finish says laps and total time');
  check(s.said.filter((x) => x.type === 'best').length === 1 && s.said.every((x) => !/Lane/.test(x.text)), 'one car: a best lap (the other is on the last-lap crossing, which outranks it), and no lane names');
  check(!s.said.some((x) => x.type === 'lead'), 'one car: nobody to lead');
}

// --- practice: only bests, cars off, and (chatty) charges ---
{
  const s = sim({ race: 0, level: 'all' });
  run(s, [s.plan(0, [2.4, 2.8, 2.7, 2.6, 2.5, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6]), s.plan(0.3, [2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9, 2.9])]);
  const t = types(s.said);
  check(!t.some((x) => ['lead', 'lastLap', 'finish', 'closing', 'toGo'].includes(x)), `practice has no race lines (${[...new Set(t)].join(', ')})`);
  const charge = s.said.filter((x) => x.type === 'charge');
  check(charge.length === 1 && charge[0].lane === 0 && near(charge[0].t, 13), 'three quicker laps in a row: one charge line');
  const w = sim({ race: 0 });
  [0, 2.6, 5.1, 7.5, 9.8].forEach((t) => w.cross(0, t));
  const bests = w.said.filter((x) => x.type === 'best');
  check(bests.length === 3 && new Set(bests.map((x) => x.text.replace(/[\d.]+/g, ''))).size === 3, `the best-lap wording changes from one to the next (${bests.map((x) => x.text).join(' | ')})`);
}

// --- track records ---
{
  const lanes = [{ passes: [0, 2.5, 4.95], laps: [2.5, 2.45], finished: false, total: null }, { passes: [0.1, 2.7], laps: [2.6], finished: false, total: null }];
  const c = new RaceCaller('key');
  const rec = c.lap({ n: 2, race: 0, now: 4.95, lanes, record: 2.47 }, 0);
  check(rec && rec.type === 'record' && /track record/i.test(rec.text) && /Lane 1/.test(rec.text) && rec.text.includes('2.45'), `faster than the layout's record: "${rec && rec.text}"`);
  const best = new RaceCaller('key').lap({ n: 2, race: 0, now: 4.95, lanes, record: 2.40 }, 0);
  check(best && best.type === 'best', 'a session best that misses the record is just a best lap');
  const none = new RaceCaller('key').lap({ n: 2, race: 0, now: 4.95, lanes, record: null }, 0);
  check(none && none.type === 'best', 'no record yet (a new layout): a best lap, as before');
  const one = new RaceCaller('key').lap({ n: 1, race: 0, now: 4.95, lanes: [lanes[0]], record: 2.5 }, 0);
  check(one && /^(New track record! |Track record! )2\.45\.$/.test(one.text), `one car: "${one && one.text}"`);
  check(!new RaceCaller('off').lap({ n: 2, race: 0, now: 4.95, lanes, record: 2.47 }, 0), 'off: not said');
}

// --- a car stops ---
{
  const s = sim({ race: 0, level: 'key' });
  const a = s.plan(0, [2.5, 2.5, 2.5]);          // then stops after crossing at 7.5
  a.forEach((t) => s.cross(0, t));
  check(!s.check(7.5 + 4.9), 'not off within twice its lap time (5 s)');
  const off = s.check(7.5 + 5.1);
  check(off && off.type === 'off' && /^Lane 1 /.test(off.text), `off just after twice its lap time: "${off && off.text}"`);
  check(!s.check(14) && !s.check(30), 'said once per stop');
  const back = s.cross(0, 31);
  check(!back || back.type !== 'back', 'key moments: nothing when it goes again');
  check(!s.check(31 + 4.9) && s.check(31 + 5.1), 'after crossing again it can be called off again (its median lap is still 2.5 s)');
  const two = sim({ race: 0 });
  [0, 2.5, 5].forEach((t) => two.cross(0, t));
  [0.2, 2.8, 5.4].forEach((t) => two.cross(1, t));
  const o2 = two.check(11);
  check(o2 && /^Both cars/.test(o2.text) && !two.check(11.5) && !two.check(20), `two cars stopping together: "${o2 && o2.text}", once`);
  const apart = sim({ race: 0 });
  [0, 2.5, 5].forEach((t) => apart.cross(0, t));
  [0.2, 2.8, 5.4, 8.0].forEach((t) => apart.cross(1, t));
  const first = apart.check(10.5), second = apart.check(13.5);
  check(first && first.lane === 0 && second && second.lane === 1 && /^Lane 2 /.test(second.text), 'two cars stopping a moment apart: each is called');

  const c = sim({ race: 0, level: 'all' });
  [0, 2.5, 5, 7.5].forEach((t) => c.cross(0, t));
  c.check(13);
  const line = c.cross(0, 20);
  check(line && line.type === 'back', `chatty: "${line && line.text}" when it goes again`);
  const fast = sim({ race: 0 });
  [0, 1.2, 2.4].forEach((t) => fast.cross(0, t));
  check(!fast.check(2.4 + 3.9) && fast.check(2.4 + 4.1), 'quick laps: off after 4 s at least');
  // Practice: Stop at 8, Start again at 60. Time counts from the restart, not the last crossing.
  const re = sim({ race: 0 }), reBoard = (now) => ({ n: 2, race: 0, now, fromGo: false, from: 60, lanes: re.lanes });
  [0, 2.5, 5].forEach((t) => re.cross(0, t));
  check(!re.caller.check(reBoard(60.5)) && !re.caller.check(reBoard(64.9)) && re.caller.check(reBoard(65.1)), 'after Stop and Start, a car is off only once it has been still since the restart');
  const lap1 = sim({ race: 0 });
  lap1.cross(0, 0);
  check(!lap1.check(7.9) && lap1.check(8.1), 'no lap yet: off after 8 s');
  const done = sim({ n: 1, race: 5 });
  done.plan(0, Array(5).fill(2.5)).forEach((t) => done.cross(0, t));
  check(!done.check(60), 'a car that has finished is not off');
}

// --- chatty race lines ---
{
  const s = sim({ race: 12, level: 'all' });
  // Lane 2 trails by 1.2 s, then reels Lane 1 in: within 0.5 s at the line on lap 5.
  const a = s.plan(0.0, Array(12).fill(2.5));
  const b = s.plan(1.2, [2.5, 2.5, 2.2, 2.3, 2.3, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5]);
  run(s, [a, b]);
  console.log('   chatty:', s.said.map((x) => `${x.t.toFixed(2)} ${x.text}`).join(' | '));
  const close = s.said.filter((x) => x.type === 'closing');
  check(close.length === 1 && close[0].lane === 1, `closing in, once, for the chaser (${close.map((x) => x.text)})`);
  const toGo = s.said.filter((x) => x.type === 'toGo');
  check(toGo.length === 1 && toGo[0].lane === 0 && s.lanes[0].passes.indexOf(toGo[0].t) === 7, 'five to go, once, when the leader has done 7 of 12');
}

// --- levels ---
{
  const s = sim({ race: 5, level: 'off' });
  run(s, [s.plan(0, [2.5, 2.4, 2.3, 2.2, 2.1]), s.plan(0.1, [2.6, 2.6, 2.6, 2.6, 2.6])]);
  s.check(60);
  check(s.said.length === 0, 'off: nothing');
  check(CALLOUT_LEVELS.key.every((t) => CALLOUT_LEVELS.all.includes(t)), 'chatty says everything key moments say');
  const all = Object.keys(CALLOUT_RANK);
  check(all.every((t) => CALLOUT_LEVELS.all.includes(t)), 'every kind of line is spoken at some level');
  check(Object.values(CALLOUT_WORDS).every((w) => (w.one || w.two).length && [].concat(w.one || [], w.two || []).every((x) => !/\{(?!L\}|l\}|m\}|time\}|total\}|laps\})/.test(x))), 'every wording uses only names the caller fills in');
  const j = new RaceCaller('key').jump({ n: 2, lanes: [] }, 1);
  check(j && j.rank === CALLOUT_RANK.jump && /Lane 2/.test(j.text), `jump start: "${j && j.text}"`);
}

// --- spoken times ---
check(spokenTime(2.314) === '2.31' && spokenTime(25.31, true) === '25.3 seconds' && spokenTime(0.42, true) === '0.42 seconds' && spokenTime(1.04, true) === '1 second',
  `times read well: ${spokenTime(2.314)}, ${spokenTime(25.31, true)}, ${spokenTime(0.42, true)}, ${spokenTime(1.04, true)}`);
check(spokenTime(64.25, true) === '1 minute 4.3 seconds' || spokenTime(64.25, true) === '1 minute 4.2 seconds', `over a minute: ${spokenTime(64.25, true)}`);

// --- the voice ---
{
  const log = [];
  const ends = [];
  const v = new CalloutVoice({ speak: (text, done) => { log.push(text); ends.push(done); }, cancel: () => log.push('(cancel)') });
  const said = (text, rank, t) => v.say(text, rank, t);
  check(said('Lane 1, 2.50', 0, 0), 'a lap time is spoken');
  check(said('Lane 2, 2.48', 0, 0.3), 'a newer lap time replaces an older one');
  check(said('Lane 2 takes the lead!', 3, 0.5), 'a callout cuts in on a lap time');
  check(!said('Lane 1, 2.51', 0, 0.8), 'a lap time waits for a callout to finish (it is dropped)');
  check(!said('Lane 1 is off!', 3, 1.0), 'an equal callout does not cut in');
  check(said('Lane 2 wins!', 5, 1.1), 'a higher callout does');
  ends[ends.length - 1]();
  check(said('Lane 1, 2.52', 0, 1.3), 'once it has been said, the voice is free');
  check(!said('Lane 1 is on a charge.', 1, 2.0), 'a rank 1 line keeps 3 s clear of the last callout');
  check(said('Lane 1 is on a charge.', 1, 4.2), '…and is said after that');
  const v2 = new CalloutVoice({ speak: () => {}, cancel: () => {} });
  v2.say('Lane 2 takes the lead!', 3, 10);
  check(!v2.say('Lane 1 is off!', 3, 10.5) && v2.say('Lane 1 is off!', 3, 13), "if the end of a line is never reported, it's timed out by its length");
  // A close finish: the second line waits for the first instead of being dropped.
  const log4 = [], ends4 = [];
  const v4 = new CalloutVoice({ speak: (text, done) => { log4.push(text); ends4.push(done); }, cancel: () => log4.push('(cancel)') });
  v4.say('Lane 2 wins!', 5, 20, true);
  check(v4.say('Lane 1 second, 0.3 seconds back.', 5, 20.3, true) && log4.join('|') === '(cancel)|Lane 2 wins!|Lane 1 second, 0.3 seconds back.', `finish lines queue: ${log4.join(' | ')}`);
  ends4[0]();
  check(v4.busy(20.5), 'the voice stays busy until the queued line has been said');
  ends4[1]();
  check(!v4.busy(20.6), '…and is free after it');
  const v5 = new CalloutVoice({ speak: () => {}, cancel: () => {} });
  v5.say('Lane 2 takes the lead!', 3, 0);
  check(!v5.say('Lane 2, best lap', 2, 0.2, true), 'queue only waits behind a line of the same rank');
  const fin = sim({ race: 5 });
  run(fin, [fin.plan(0, Array(5).fill(2.5)), fin.plan(0.1, Array(5).fill(2.5))]);
  const fl = fin.said.filter((x) => x.type === 'finish');
  check(fl.length === 2 && fl.every((x) => x.queue === true) && new RaceCaller().jump({ n: 2 }, 0).queue === true && fin.said.filter((x) => x.type !== 'finish').every((x) => !x.queue), 'finish and jump lines queue; the others do not');
  const v3 = new CalloutVoice({ speak: () => { throw new Error('no voice'); }, cancel: () => {} });
  check(v3.say('x', 3, 0) === false && v3.say('y', 3, 0.1) === false, 'no speech: nothing breaks');
}

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
