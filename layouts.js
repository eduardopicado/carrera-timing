/*
 * Track layouts. The same Carrera GO!!! set builds several tracks, and each
 * one needs its own setup and has its own lap times. A layout keeps:
 *
 *   name     what you call it ("Oval", "Figure 8")
 *   boxes    the camera lane boxes (the phone usually moves with the start line)
 *   rise, camThr, minLap   the mic trigger, camera trigger and shortest possible lap
 *   record   the fastest lap ever timed on it: { t, lane, two, at }
 *
 * Everything else (race length, start, sounds, voice) is the same for all.
 *
 * The app works on cfg's own copies of the layout's settings, as before
 * layouts existed: syncLayout() copies them back into the active layout on
 * every save, and useLayout() loads another layout's into cfg.
 *
 * The record only moves with live timing (mic or camera), never from a
 * recording. It is worked out from the record before the session and the
 * session's laps, so a mic amend that changes a lap changes the record with it.
 */
const LAYOUT_KEYS = ['boxes', 'rise', 'camThr', 'minLap'];
const MAX_LAYOUTS = 6;
const LAYOUT_NAME_MAX = 24;

const copyBoxes = (b) => (Array.isArray(b) ? [0, 1].map((i) => (b[i] ? Object.assign({}, b[i]) : null)) : [null, null]);
const copyValue = (k, v) => (k === 'boxes' ? copyBoxes(v) : v);

/** Gives cfg its layouts: the first time, one layout from the settings it already has. */
function migrateLayouts(cfg) {
  if (!Array.isArray(cfg.layouts) || !cfg.layouts.length) {
    const first = { id: 'L1', name: 'Layout 1', record: null };
    LAYOUT_KEYS.forEach((k) => { first[k] = copyValue(k, cfg[k]); });
    cfg.layouts = [first];
  }
  if (!cfg.layouts.some((l) => l.id === cfg.layout)) cfg.layout = cfg.layouts[0].id;
  loadLayout(cfg, activeLayout(cfg));
  return cfg;
}
function activeLayout(cfg) { return cfg.layouts.find((l) => l.id === cfg.layout) || cfg.layouts[0]; }
function loadLayout(cfg, l) { LAYOUT_KEYS.forEach((k) => { if (l[k] !== undefined) cfg[k] = copyValue(k, l[k]); }); }
/** The settings cfg is working with go back into the active layout. */
function syncLayout(cfg) {
  if (!Array.isArray(cfg.layouts)) return;
  const l = activeLayout(cfg);
  LAYOUT_KEYS.forEach((k) => { l[k] = copyValue(k, cfg[k]); });
}
/** Switches to layout id: keeps the current one's settings, loads the new one's. */
function useLayout(cfg, id) {
  const l = cfg.layouts.find((x) => x.id === id);
  if (!l) return null;
  syncLayout(cfg);
  cfg.layout = id;
  loadLayout(cfg, l);
  return l;
}
function cleanName(name, fallback) {
  const n = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, LAYOUT_NAME_MAX);
  return n || fallback;
}
/** A new layout, starting from the current one's settings (the phone often stays put), and switches to it. */
function addLayout(cfg, name) {
  if (cfg.layouts.length >= MAX_LAYOUTS) return null;
  let k = 1;
  while (cfg.layouts.some((l) => l.id === 'L' + k)) k++;
  let n = cfg.layouts.length + 1;
  while (cfg.layouts.some((l) => l.name === 'Layout ' + n)) n++;
  syncLayout(cfg);
  const l = { id: 'L' + k, name: cleanName(name, 'Layout ' + n), record: null };
  LAYOUT_KEYS.forEach((key) => { l[key] = copyValue(key, cfg[key]); });
  cfg.layouts.push(l);
  return useLayout(cfg, l.id);
}
/** Deletes a layout, unless it's the only one. Deleting the active one switches to the first. */
function removeLayout(cfg, id) {
  if (cfg.layouts.length < 2 || !cfg.layouts.some((l) => l.id === id)) return false;
  const was = cfg.layout === id;
  cfg.layouts = cfg.layouts.filter((l) => l.id !== id);
  if (was) { cfg.layout = cfg.layouts[0].id; loadLayout(cfg, cfg.layouts[0]); }
  return true;
}
function renameLayout(cfg, id, name) {
  const l = cfg.layouts.find((x) => x.id === id);
  if (!l) return false;
  l.name = cleanName(name, l.name);
  return true;
}

/**
 * The record after this session's laps. base: the record before the session
 * (or null); lanes: [{ laps }]; two: two lanes; at: when, for a new record.
 * Returns base itself when no lap beats it.
 */
function recordFrom(base, lanes, two, at) {
  let best = base;
  lanes.forEach((l, i) => l.laps.forEach((t) => {
    if (isFinite(t) && t > 0 && (!best || t < best.t)) best = { t, lane: i, two: !!two, at };
  }));
  return best;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LAYOUT_KEYS, MAX_LAYOUTS, LAYOUT_NAME_MAX, migrateLayouts, activeLayout, syncLayout, useLayout, addLayout, removeLayout, renameLayout, recordFrom };
}
