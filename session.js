/*
 * The race session as an explicit state machine.
 *
 *   idle ──Start──▶ arming ──device ready──▶ countdown ──GO──▶ racing
 *    ▲                │  └──(start straight away)──────────────────▲ │
 *    │             denied                                            │ Stop
 *    └──Reset── stopped ◀────────────Stop─── countdown, racing ◀─────┘
 *
 *   reviewing: the board shows a recording ("Check a recording")
 *   mirroring: this device shows another device's laps (Second screen)
 *
 * "arming" is the moment the microphone or camera is being opened. It used to
 * be invisible (running was still false), so a second tap on Start opened the
 * microphone twice. Every handler now asks the state instead of combining
 * flags, and every change goes through can(from, to).
 */
const SESSION = {
  idle: ['arming', 'reviewing', 'mirroring'],
  arming: ['countdown', 'racing', 'idle', 'stopped'],      // ready, or back where it was if refused
  countdown: ['racing', 'stopped'],
  racing: ['stopped'],
  stopped: ['idle', 'arming', 'reviewing', 'mirroring'],
  reviewing: ['idle', 'arming', 'reviewing', 'mirroring'],
  mirroring: ['idle'],
};
/** States in which the device is busy timing: setup tools, Reset and mode changes wait. */
const TIMING = ['arming', 'countdown', 'racing'];
/** States from which Start, Reset, Check a recording and Show laps are allowed. */
const AT_REST = ['idle', 'stopped', 'reviewing'];
const canGo = (from, to) => !!(SESSION[from] && SESSION[from].indexOf(to) >= 0);

if (typeof module !== 'undefined' && module.exports) module.exports = { SESSION, TIMING, AT_REST, canGo };
