/**
 * One watchdog for all live code frames of the page.
 *
 * Every frame reports that it is alive once a second. The browser may run all sandboxed frames of the page
 * in one process, so an endless loop in one card silences the healthy cards too, and silence alone does not
 * tell which card is guilty. When several frames go silent, all of them are removed (the hung process has
 * no frames left and dies) and started again one at a time: the one that goes silent while it is being
 * started is the guilty one and stays stopped, the others come back.
 */
export const RUN = "run";
export const HOLD = "hold";
export const STOPPED = "stopped";

export const WATCH_MS = 2000;
// Silent checks in a row that mean a hung script
const WATCH_MISSES = 4;
// A restarted frame passes after this many checks with a sign of life and fails after this many without
const PROBE_OKS = 2;
const PROBE_MISSES = 3;
// Restarts that found nobody guilty (the loop begins later than the probe lasts) before giving up
const MAX_FRUITLESS = 2;

const HUNG = `The code stopped responding for ${(WATCH_MS * WATCH_MISSES) / 1000} seconds and was stopped: probably an endless loop`;
const HUNG_ON_START =
    "The code hangs when it starts and was stopped: probably an endless loop";
const HUNG_SOMEWHERE =
    "A code card on this board keeps hanging and takes the other code cards with it, so they were stopped. Fix or delete the card with the endless loop and reload the page";

const members = new Set();
let timer = null;
let recovery = null;
let fruitless = 0;

const pageHidden = () => typeof document !== "undefined" && document.hidden;

const run = (m) => {
    Object.assign(m, {
        mode: RUN,
        started: false,
        beats: 0,
        misses: 0,
        oks: 0,
    });
    m.onMode(RUN);
};
const hold = (m) => {
    m.mode = HOLD;
    m.onMode(HOLD);
};
const stop = (m, message) => {
    m.mode = STOPPED;
    m.onMode(STOPPED, message);
};

const watch = (hidden) => {
    let hung = false;
    const silent = [];
    for (const m of members) {
        if (m.mode !== RUN) continue;
        if (m.beats === 0) silent.push(m);
        if (!m.started) continue;
        if (m.beats > 0) m.misses = 0;
        // Browsers slow timers down in hidden tabs and may do so in frames outside the screen
        else if (!hidden && m.isVisible()) m.misses++;
        if (m.misses >= WATCH_MISSES) hung = true;
    }
    for (const m of members) m.beats = 0;
    if (!hung) return;

    if (silent.length === 1) {
        stop(silent[0], HUNG);
        return;
    }
    if (fruitless >= MAX_FRUITLESS) {
        silent.forEach((m) => stop(m, HUNG_SOMEWHERE));
        return;
    }
    // Frames that still report live in another process and are left alone
    silent.forEach(hold);
    recovery = { queue: silent, passed: [], current: null, found: false };
};

const recover = (hidden) => {
    const r = recovery;
    const c = r.current;
    const beats = c?.beats ?? 0;
    for (const m of members) m.beats = 0;
    if (hidden) return;

    if (c) {
        if (beats === 0) c.misses++;
        else if (c.started) c.oks++;
        if (c.misses >= PROBE_MISSES) {
            stop(c, HUNG_ON_START);
            r.found = true;
            r.current = null;
            // The hung process must lose all its frames to die; they return on the next check
            r.passed.forEach(hold);
            return;
        }
        if (c.oks < PROBE_OKS) return;
        r.passed.push(c);
        r.current = null;
    }

    r.passed.filter((m) => m.mode === HOLD).forEach(run);
    const next = r.queue.shift();
    if (next) {
        r.current = next;
        run(next);
        return;
    }
    fruitless = r.found ? 0 : fruitless + 1;
    recovery = null;
};

export const tick = () => {
    const hidden = pageHidden();
    if (recovery) recover(hidden);
    else watch(hidden);
};

/**
 * @param onMode    (mode, message) => void: RUN = show the frame, HOLD and STOPPED = remove it
 * @param isVisible () => boolean: the frame is on the screen
 */
export const join = (onMode, isVisible) => {
    const m = {
        onMode,
        isVisible,
        mode: RUN,
        started: false,
        beats: 0,
        misses: 0,
        oks: 0,
    };
    members.add(m);
    // A card that appears during a restart waits for its turn like the others
    if (recovery) {
        hold(m);
        recovery.queue.push(m);
    }
    timer ??= setInterval(tick, WATCH_MS);
    return m;
};

export const leave = (m) => {
    members.delete(m);
    if (recovery) {
        recovery.queue = recovery.queue.filter((x) => x !== m);
        recovery.passed = recovery.passed.filter((x) => x !== m);
        if (recovery.current === m) recovery.current = null;
    }
    if (members.size) return;
    clearInterval(timer);
    timer = null;
    recovery = null;
    fruitless = 0;
};

/** Any message from the frame. */
export const beat = (m) => {
    m.beats++;
};

/** The code was sent to the frame: from now on silence counts. */
export const started = (m) => {
    m.started = true;
};
