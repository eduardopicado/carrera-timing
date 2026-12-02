/*
 * The second-screen link as an explicit state machine. Both devices use it:
 * the timing device sends ("send"), the other screen shows its laps ("show").
 *
 *   idle         → connecting    Send or Show tapped. Both buttons are off from here,
 *                                so a second tap can't open a second connection.
 *   connecting   → waiting       the relay answered
 *   connecting   → idle          the relay didn't answer, or Cancel
 *   waiting      → live          the other device is there (a hello, or a board)
 *   live         → waiting       the other device has been quiet for 12 s, or the screen said bye
 *   live         → ended         showing: the timing device said bye. Its last board stays up.
 *   ended        → live          the timing device starts sending again
 *   waiting, live, ended → reconnecting   the network dropped
 *   reconnecting → waiting, live          back, depending on whether the other device was seen lately
 *   anything     → idle          Stop
 *
 * Before, "connecting" only existed as a button's label and the role was set
 * once the connection opened, so Send then Show opened two connections and
 * Stop closed only one.
 */
const LINK = {
  idle: ['connecting'],
  connecting: ['waiting', 'idle'],
  waiting: ['live', 'reconnecting', 'idle'],
  live: ['waiting', 'ended', 'reconnecting', 'idle'],
  ended: ['live', 'reconnecting', 'idle'],
  reconnecting: ['waiting', 'live', 'idle'],
};
/** The other device counts as gone after this long without a hello or a board (ms). */
const LINK_QUIET = 12000;
const canLink = (from, to) => !!(LINK[from] && LINK[from].indexOf(to) >= 0);

/** What the panel says, and the word on the pill, for each role and state. */
const LINK_TEXT = {
  send: {
    connecting: ['Connecting to the relay…', 'Connecting'],
    waiting: ['Open Pit Wall on the other device, go to Second screen, and enter this code.', 'Sending'],
    live: ['A screen is showing these laps.', 'Sending'],
    reconnecting: ['Reconnecting to the relay…', 'Sending'],
  },
  show: {
    connecting: ['Connecting to the relay…', 'Connecting'],
    waiting: ['Connected. Waiting for the timing device: press Send laps to another screen on it.', 'Showing'],
    live: ['Showing laps from the timing device.', 'Showing'],
    ended: ['The timing device stopped sending. These are its last laps.', 'Ended'],
    reconnecting: ['Reconnecting to the relay…', 'Showing'],
  },
};

if (typeof module !== 'undefined' && module.exports) module.exports = { LINK, LINK_QUIET, LINK_TEXT, canLink };
