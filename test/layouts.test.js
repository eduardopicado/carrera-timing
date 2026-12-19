// Track layouts (layouts.js): each keeps its own setup and track record.
//   node test/layouts.test.js
const path = require('path');
const L = require(path.join(__dirname, '..', 'layouts.js'));

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
const box = (x) => ({ x, y: 0.3, w: 0.04, h: 0.15 });
// Settings as a phone that used Pit Wall before layouts has them.
const oldCfg = () => ({ mode: 'cam', race: 10, rise: 14, camThr: 22, minLap: 1.8, boxes: [box(0.4), box(0.6)], cues: 'all' });

// --- a phone that used Pit Wall before layouts ---
{
  const cfg = L.migrateLayouts(oldCfg());
  check(cfg.layouts.length === 1 && cfg.layouts[0].name === 'Layout 1' && cfg.layout === cfg.layouts[0].id, 'its settings become Layout 1');
  const l = cfg.layouts[0];
  check(l.rise === 14 && l.camThr === 22 && l.minLap === 1.8 && l.boxes[0].x === 0.4 && l.boxes[1].x === 0.6 && l.record === null, 'with its boxes, triggers and shortest lap, and no record yet');
  check(l.boxes !== cfg.boxes && l.boxes[0] !== cfg.boxes[0], 'as a copy: drawing a box changes the layout only when saved');
  const again = L.migrateLayouts(JSON.parse(JSON.stringify(cfg)));
  check(again.layouts.length === 1 && again.layouts[0].rise === 14, 'loading again keeps it as it is');
  const lost = L.migrateLayouts(Object.assign(JSON.parse(JSON.stringify(cfg)), { layout: 'gone' }));
  check(lost.layout === lost.layouts[0].id, 'an unknown active layout falls back to the first');
}

// --- adding, switching, saving ---
{
  const cfg = L.migrateLayouts(oldCfg());
  const oval = cfg.layouts[0];
  L.renameLayout(cfg, oval.id, '  Oval   short ');
  check(oval.name === 'Oval short', `names are tidied ("${oval.name}")`);
  const fig = L.addLayout(cfg, 'Figure 8');
  check(fig && cfg.layout === fig.id && cfg.layouts.length === 2, 'adding a layout switches to it');
  check(fig.minLap === 1.8 && fig.boxes[0].x === 0.4 && fig.record === null, 'it starts from the current setup, with no record');
  // Change the Figure 8's setup the way the app does: on cfg, then save.
  cfg.minLap = 3.1; cfg.camThr = 30; cfg.boxes[0] = box(0.2); L.syncLayout(cfg);
  check(fig.minLap === 3.1 && fig.camThr === 30 && fig.boxes[0].x === 0.2, 'saving puts the changes in the active layout');
  check(oval.minLap === 1.8 && oval.camThr === 22 && oval.boxes[0].x === 0.4, '…and leaves the other layout alone');
  L.useLayout(cfg, oval.id);
  check(cfg.minLap === 1.8 && cfg.camThr === 22 && cfg.boxes[0].x === 0.4 && cfg.race === 10 && cfg.cues === 'all', 'switching back loads its setup; race length and sounds are shared');
  cfg.rise = 9;                                          // changed, not saved yet
  L.useLayout(cfg, fig.id);
  check(oval.rise === 9 && cfg.rise === 14 && cfg.minLap === 3.1, 'switching keeps unsaved changes in the layout being left');
  check(L.useLayout(cfg, 'nope') === null && cfg.layout === fig.id, 'an unknown layout changes nothing');
  check(L.addLayout(cfg).name === 'Layout 3', 'an unnamed new layout gets the next number');
  while (L.addLayout(cfg));
  check(cfg.layouts.length === L.MAX_LAYOUTS, `up to ${L.MAX_LAYOUTS} layouts`);
  check(new Set(cfg.layouts.map((l) => l.id)).size === cfg.layouts.length, 'every layout has its own id');
  L.renameLayout(cfg, fig.id, '   ');
  check(fig.name === 'Figure 8', 'a blank name keeps the old one');
  L.renameLayout(cfg, fig.id, 'x'.repeat(40));
  check(fig.name.length === L.LAYOUT_NAME_MAX, 'long names are cut short');
}

// --- deleting ---
{
  const cfg = L.migrateLayouts(oldCfg());
  check(!L.removeLayout(cfg, cfg.layout), 'the only layout cannot be deleted');
  const a = cfg.layouts[0], b = L.addLayout(cfg, 'B');
  cfg.minLap = 4; L.syncLayout(cfg);
  check(L.removeLayout(cfg, b.id) && cfg.layout === a.id && cfg.minLap === 1.8 && cfg.layouts.length === 1, 'deleting the active layout switches to the first, with its setup');
  const c = L.addLayout(cfg, 'C');
  L.useLayout(cfg, a.id);
  check(L.removeLayout(cfg, c.id) && cfg.layout === a.id, 'deleting another layout keeps the active one');
}

// --- track records ---
{
  const at = '2026-12-18T10:00:00Z';
  const lanes = [{ laps: [2.6, 2.48, 2.55] }, { laps: [2.7, 2.51] }];
  const r = L.recordFrom(null, lanes, true, at);
  check(r && r.t === 2.48 && r.lane === 0 && r.two && r.at === at, 'no record yet: the fastest lap of the session, its lane and when');
  const base = { t: 2.41, lane: 1, two: true, at: '2026-12-01T10:00:00Z' };
  check(L.recordFrom(base, lanes, true, at) === base, 'a slower session leaves the record as it was');
  check(L.recordFrom(base, [{ laps: [2.41] }], true, at) === base, 'equalling it is not a new record');
  const beat = L.recordFrom(base, [{ laps: [2.5] }, { laps: [2.6, 2.39] }], true, at);
  check(beat.t === 2.39 && beat.lane === 1 && beat.at === at, 'a faster lap is the new record');
  // A mic amend makes that lap slower again: worked out from the base, the record goes back.
  check(L.recordFrom(base, [{ laps: [2.5] }, { laps: [2.6, 2.44] }], true, at) === base, 'if that lap is amended slower, the record is the old one again');
  check(L.recordFrom(null, [{ laps: [] }], false, at) === null, 'no laps: still no record');
  check(L.recordFrom(null, [{ laps: [2.5] }], false, at).two === false, 'one car: the record says so');
}

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
