/* ================================================================
   STOPWATCH APP — script.js
   Description: All timer logic, lap tracking, UI updates,
                keyboard shortcuts, and progress ring animation.

   TABLE OF CONTENTS
   -----------------
   1.  State Variables
   2.  DOM Element References
   3.  Timer Core — start / pause / reset
   4.  setInterval Tick Function
   5.  Time Formatting Helper
   6.  UI Update Functions
   7.  Lap Recording Logic
   8.  Lap List Rendering
   9.  Lap Summary (best / worst / average)
   10. Progress Ring Animation
   11. Button State Management
   12. Status Bar Updates
   13. Keyboard Shortcuts
   14. Initialisation
================================================================ */


/* ================================================================
   1. STATE VARIABLES
   ─────────────────────────────────────────
   These variables hold the entire app's state.
   All UI is driven by these — never read the DOM for state.
================================================================ */

let intervalId    = null;   // Holds the ID returned by setInterval()
                            // null means the timer is NOT running

let startTime     = 0;      // The timestamp (ms) when Start was clicked
                            // or when Resume was clicked after a pause

let elapsedBefore = 0;      // Accumulated elapsed time from previous
                            // run segments (ms). Needed for pause/resume:
                            // When paused, we save how far we got.
                            // On resume, we add that to the new run.

let lapTimes      = [];     // Array of lap duration objects:
                            // { number, duration, totalTime, timestamp }

let lapStartTime  = 0;      // The elapsed time at the moment Lap was
                            // last pressed (used to compute lap duration)

let isRunning     = false;  // Boolean: is the clock ticking right now?


/* ================================================================
   2. DOM ELEMENT REFERENCES
   ─────────────────────────────────────────
   Cache all DOM references once at startup.
   Querying the DOM repeatedly inside a loop is slow —
   do it once, store the result in a variable.
================================================================ */

const timeDisplay  = document.getElementById('timeDisplay');
const timeHours    = document.getElementById('timeHours');
const timeMinutes  = document.getElementById('timeMinutes');
const timeSeconds  = document.getElementById('timeSeconds');
const timeMs       = document.getElementById('timeMs');

const btnStart     = document.getElementById('btnStart');
const btnPause     = document.getElementById('btnPause');
const btnLap       = document.getElementById('btnLap');
const btnReset     = document.getElementById('btnReset');

const statusDot    = document.getElementById('statusDot');
const statusText   = document.getElementById('statusText');

const lapsSection  = document.getElementById('lapsSection');
const lapsList     = document.getElementById('lapsList');
const lapsCount    = document.getElementById('lapsCount');
const lapsSummary  = document.getElementById('lapsSummary');
const summaryBest  = document.getElementById('summaryBest');
const summaryWorst = document.getElementById('summaryWorst');
const summaryAvg   = document.getElementById('summaryAvg');
const btnClear     = document.getElementById('btnClear');

const progressRing = document.getElementById('progressRing');

// The circumference of the SVG ring (2 × π × r = 2 × 3.14159 × 108 ≈ 678.6)
const RING_CIRCUMFERENCE = 2 * Math.PI * 108;


/* ================================================================
   3. TIMER CORE — start / pause / reset
   ─────────────────────────────────────────
   These three functions form the heart of the app.
================================================================ */

/**
 * handleStart()
 * ─────────────
 * Called when the user clicks Start (or presses Space).
 *
 * HOW IT WORKS:
 * 1. Record the current real-world time via Date.now().
 *    Date.now() returns milliseconds since Jan 1, 1970 (Unix epoch).
 * 2. Start setInterval() — it fires our tick() function every 10ms.
 * 3. Update state flags and the UI.
 *
 * WHY WE USE Date.now() INSTEAD OF COUNTING INTERVALS:
 * setInterval is NOT perfectly accurate — the browser can delay
 * firing it slightly (other scripts, tab throttling, etc.).
 * If we just counted "how many times did tick() fire × 10ms",
 * the clock would drift and fall behind real time.
 * Instead, on every tick we calculate:
 *   elapsed = (Date.now() - startTime) + elapsedBefore
 * This always reflects actual wall-clock time, never drifts.
 */
function handleStart() {
  if (isRunning) return; // Guard: do nothing if already running

  // Record the real-world moment we (re)started
  startTime = Date.now();

  // Start the interval — calls tick() every 10 milliseconds
  // setInterval(callback, delay) returns a numeric ID
  // We store it in intervalId so we can stop it later with clearInterval()
  intervalId = setInterval(tick, 10);

  isRunning = true;

  // If this is the very first start (no laps yet), record lap start
  if (lapTimes.length === 0) {
    lapStartTime = 0;
  }

  updateButtonStates();
  updateStatus('running');
}


/**
 * handlePause()
 * ─────────────
 * Called when the user clicks Pause (or presses Space while running).
 *
 * HOW IT WORKS:
 * 1. Stop the interval — clearInterval() cancels the scheduled calls.
 * 2. Save how much time has elapsed so far into elapsedBefore.
 *    This is critical: when the user resumes, we'll add this to
 *    the new run segment.
 *
 * EXAMPLE:
 *   User starts at 0ms.
 *   After 5000ms (5 seconds), user pauses.
 *   elapsedBefore = 5000.
 *   intervalId cleared — tick() stops firing.
 *   User resumes. startTime = Date.now() again.
 *   On the next tick: elapsed = (Date.now() - startTime) + 5000
 *   So the clock picks up exactly where it left off.
 */
function handlePause() {
  if (!isRunning) return; // Guard: do nothing if already paused

  // Stop the interval
  clearInterval(intervalId);
  intervalId = null;

  // Save elapsed time so resume can continue from here
  elapsedBefore += Date.now() - startTime;

  isRunning = false;

  updateButtonStates();
  updateStatus('paused');
}


/**
 * handleReset()
 * ─────────────
 * Stops the timer and resets all state to zero.
 * Does NOT clear the lap history — the user must click "Clear all".
 */
function handleReset() {
  // Stop the timer if it's running
  clearInterval(intervalId);
  intervalId = null;

  // Reset all state variables
  startTime     = 0;
  elapsedBefore = 0;
  lapStartTime  = 0;
  isRunning     = false;

  // Reset the display to 00:00:00.000
  updateDisplay(0);

  // Reset progress ring to empty
  updateProgressRing(0);

  updateButtonStates();
  updateStatus('idle');
}


/* ================================================================
   4. setInterval TICK FUNCTION
   ─────────────────────────────────────────
   tick() is called every 10ms while the timer is running.
   It calculates the current elapsed time and updates the display.

   HOW setInterval WORKS:
   ─────────────────────
   setInterval(fn, delay) tells the browser:
     "Call fn() repeatedly, with at least 'delay' ms between each call."

   It is NOT a guarantee of exact timing — it's a minimum delay.
   The actual call might happen a few ms later, depending on:
     • Other JavaScript currently executing
     • The browser's rendering workload
     • Tab throttling (background tabs get much slower intervals)

   That's why we measure real elapsed time via Date.now()
   rather than incrementing a counter.

   clearInterval(id) cancels the interval — tick() stops firing.
================================================================ */

/**
 * tick()
 * ──────
 * Runs every ~10ms while the timer is active.
 * Calculates total elapsed time and updates the display.
 */
function tick() {
  // Total elapsed ms = (time since last start) + (time from before pause)
  const elapsed = (Date.now() - startTime) + elapsedBefore;

  // Update the clock face
  updateDisplay(elapsed);

  // Update the SVG progress ring (fills once per minute)
  updateProgressRing(elapsed);
}


/* ================================================================
   5. TIME FORMATTING HELPER
   ─────────────────────────────────────────
   Converts raw milliseconds into a human-readable time string.
================================================================ */

/**
 * formatTime(ms, includeMs)
 * ─────────────────────────
 * Converts a number of milliseconds into { hours, minutes, seconds, ms }.
 *
 * @param {number}  totalMs    - Total milliseconds to format
 * @param {boolean} includeMs  - Whether to include milliseconds
 * @returns {object}             Parts of the time for display
 *
 * EXAMPLE:
 *   formatTime(75430)
 *   → { h: '00', m: '01', s: '15', ms: '430' }
 *   Meaning: 0 hours, 1 minute, 15 seconds, 430ms
 *
 * HOW THE MATH WORKS:
 *   Total ms: 75430
 *   Seconds:  Math.floor(75430 / 1000)       = 75
 *   Minutes:  Math.floor(75 / 60)             = 1
 *   Hours:    Math.floor(1 / 60)              = 0
 *   Remaining seconds: 75 % 60               = 15
 *   Remaining ms: 75430 % 1000               = 430
 *
 * pad(n, len) adds leading zeros:
 *   pad(5, 2)  → "05"
 *   pad(430,3) → "430"
 */
function formatTime(totalMs) {
  const ms      = totalMs % 1000;
  const seconds = Math.floor(totalMs / 1000) % 60;
  const minutes = Math.floor(totalMs / 60000) % 60;
  const hours   = Math.floor(totalMs / 3600000);

  return {
    h:  pad(hours,   2),
    m:  pad(minutes, 2),
    s:  pad(seconds, 2),
    ms: pad(ms,      3),
  };
}

/**
 * pad(number, length)
 * ───────────────────
 * Adds leading zeros to make a number a fixed width.
 * String.padStart(length, '0') pads from the left.
 *
 * @param {number} n      - The number to pad
 * @param {number} length - Minimum character width
 * @returns {string}
 */
function pad(n, length) {
  return String(n).padStart(length, '0');
}

/**
 * formatMs(ms)
 * ────────────
 * Formats milliseconds as a compact string for lap display: MM:SS.mmm
 *
 * @param {number} ms - Duration in milliseconds
 * @returns {string}    e.g. "01:23.456"
 */
function formatMs(ms) {
  const { m, s, ms: milli } = formatTime(ms);
  return `${m}:${s}.${milli}`;
}


/* ================================================================
   6. UI UPDATE FUNCTIONS
   ─────────────────────────────────────────
   These functions read state and push changes to the DOM.
   Keep them separate from logic — good separation of concerns.
================================================================ */

/**
 * updateDisplay(elapsed)
 * ──────────────────────
 * Updates the four time display spans in the DOM.
 *
 * We update individual <span> elements (not innerHTML of the parent)
 * to minimise DOM changes, which makes rendering smoother.
 *
 * @param {number} elapsed - Current elapsed time in ms
 */
function updateDisplay(elapsed) {
  const { h, m, s, ms } = formatTime(elapsed);
  timeHours.textContent   = h;
  timeMinutes.textContent = m;
  timeSeconds.textContent = s;
  timeMs.textContent      = ms;
}

/**
 * updateStatus(state)
 * ───────────────────
 * Updates the status bar text and the CSS classes on <body>
 * that control the status dot color and timer glow.
 *
 * @param {'idle' | 'running' | 'paused'} state
 */
function updateStatus(state) {
  // Remove all state classes from body first
  document.body.classList.remove('is-running', 'is-paused');

  const labels = {
    idle:    'Ready',
    running: 'Running',
    paused:  'Paused',
  };

  statusText.textContent = labels[state] || 'Ready';

  if (state === 'running') document.body.classList.add('is-running');
  if (state === 'paused')  document.body.classList.add('is-paused');
}

/**
 * updateButtonStates()
 * ─────────────────────
 * Enables/disables buttons based on the current app state.
 *
 * Button logic table:
 * ┌─────────┬──────────┬─────────┬───────┬───────┐
 * │ State   │  Start   │  Pause  │  Lap  │ Reset │
 * ├─────────┼──────────┼─────────┼───────┼───────┤
 * │ Idle    │ enabled  │disabled │disabl │disabl │
 * │ Running │ disabled │ enabled │enabled│enabled│
 * │ Paused  │ enabled  │disabled │disabl │enabled│
 * └─────────┴──────────┴─────────┴───────┴───────┘
 *
 * We also toggle the Start button label between "Start" and "Resume".
 */
function updateButtonStates() {
  const hasTime = elapsedBefore > 0; // True if any time has been recorded

  if (isRunning) {
    btnStart.disabled = true;
    btnPause.disabled = false;
    btnLap.disabled   = false;
    btnReset.disabled = false;

    // Visual: Start fades out when disabled
    btnStart.setAttribute('aria-label', 'Stop (already running)');
  } else {
    btnStart.disabled = false;
    btnPause.disabled = true;
    btnLap.disabled   = true;
    // Reset only makes sense if something has elapsed
    btnReset.disabled = !hasTime;

    // Change label to Resume if we have elapsed time
    const icon  = btnStart.querySelector('.btn__icon');
    const label = btnStart.querySelector('.btn__label');
    if (hasTime) {
      icon.textContent  = '▶';
      label.textContent = 'Resume';
      btnStart.setAttribute('aria-label', 'Resume stopwatch (Space)');
    } else {
      icon.textContent  = '▶';
      label.textContent = 'Start';
      btnStart.setAttribute('aria-label', 'Start stopwatch (Space)');
    }
  }
}


/* ================================================================
   7. LAP RECORDING LOGIC
   ─────────────────────────────────────────
   A "lap" records how long it took to complete one interval,
   relative to the previous lap (not from the start).
================================================================ */

/**
 * handleLap()
 * ───────────
 * Records the current lap time.
 *
 * HOW LAP TIMING WORKS:
 * ─────────────────────
 * totalElapsed = total time since very beginning
 * lapDuration  = totalElapsed - lapStartTime
 *                = time since the LAST lap (or start if no laps yet)
 *
 * Example:
 *   Lap 1: totalElapsed = 5000ms, lapStartTime = 0
 *          lapDuration = 5000ms (first 5 seconds)
 *          lapStartTime → 5000
 *
 *   Lap 2: totalElapsed = 9200ms, lapStartTime = 5000
 *          lapDuration = 4200ms (next 4.2 seconds)
 *          lapStartTime → 9200
 */
function handleLap() {
  if (!isRunning) return; // Can only lap while running

  // Calculate current total elapsed time
  const totalElapsed = (Date.now() - startTime) + elapsedBefore;

  // This lap's duration = total time minus when the last lap started
  const lapDuration = totalElapsed - lapStartTime;

  // Save the lap object
  lapTimes.push({
    number:    lapTimes.length + 1,  // Lap number (1-indexed)
    duration:  lapDuration,           // How long this lap took (ms)
    totalTime: totalElapsed,          // Total elapsed at this lap
  });

  // The next lap starts from this moment
  lapStartTime = totalElapsed;

  // Re-render the entire lap list
  renderLaps();

  // Show the laps section if it's hidden
  lapsSection.hidden = false;
}


/* ================================================================
   8. LAP LIST RENDERING
   ─────────────────────────────────────────
   Rebuilds the lap list in the DOM from the lapTimes array.
   Called every time a lap is added.
================================================================ */

/**
 * renderLaps()
 * ────────────
 * Clears and rebuilds the entire lap list.
 * Marks the best (fastest) and worst (slowest) laps.
 */
function renderLaps() {
  // Update the lap count badge
  lapsCount.textContent = lapTimes.length;

  if (lapTimes.length === 0) {
    lapsList.innerHTML = '';
    lapsSummary.hidden = true;
    return;
  }

  // Find the fastest and slowest lap durations
  const durations = lapTimes.map(l => l.duration);
  const bestMs    = Math.min(...durations);
  const worstMs   = Math.max(...durations);

  // Get the previous lap duration (for delta calculation)
  // Delta = how much faster/slower than the previous lap
  const prevDurations = [null, ...durations.slice(0, -1)];

  // Build the HTML for each lap item
  // We render newest lap first (reversed), so the user sees it at the top
  const items = [...lapTimes].reverse().map((lap, idx) => {
    const isBest  = lap.duration === bestMs && lapTimes.length > 1;
    const isWorst = lap.duration === worstMs && lapTimes.length > 1;

    // Calculate delta vs previous lap
    const prevDuration = prevDurations[lapTimes.length - 1 - idx];
    let deltaHTML = '<span class="lap-delta">—</span>';

    if (prevDuration !== null) {
      const diff = lap.duration - prevDuration;
      const sign = diff > 0 ? '+' : '';
      const cls  = diff > 0 ? 'lap-delta--slower' : diff < 0 ? 'lap-delta--faster' : '';
      deltaHTML  = `<span class="lap-delta ${cls}">${sign}${formatMs(Math.abs(diff))}</span>`;
    }

    // Badge: best / worst / plain number for others
    let badgeHTML = `<span class="lap-badge lap-badge--avg">#${lap.number}</span>`;
    if (isBest)  badgeHTML = `<span class="lap-badge lap-badge--best">Best</span>`;
    if (isWorst) badgeHTML = `<span class="lap-badge lap-badge--worst">Slow</span>`;

    // Item CSS class
    const cls = isBest ? 'lap-item--best' : isWorst ? 'lap-item--worst' : '';

    // Return the full HTML string for this lap row
    return `
      <li class="lap-item ${cls}" data-lap="${lap.number}">
        <span class="lap-num">Lap ${lap.number}</span>
        <span class="lap-time">${formatMs(lap.duration)}</span>
        ${deltaHTML}
        ${badgeHTML}
      </li>
    `;
  });

  // Write all items to the DOM at once (one DOM write = better performance)
  lapsList.innerHTML = items.join('');

  // Update the summary stats
  updateSummary(durations, bestMs, worstMs);
}

/**
 * clearLaps()
 * ───────────
 * Removes all recorded laps and hides the laps section.
 */
function clearLaps() {
  lapTimes     = [];
  lapStartTime = isRunning
    ? (Date.now() - startTime) + elapsedBefore  // Reset lap start to now
    : 0;

  lapsList.innerHTML   = '';
  lapsCount.textContent = '0';
  lapsSummary.hidden   = true;
  lapsSection.hidden   = true;
}


/* ================================================================
   9. LAP SUMMARY (best / worst / average)
================================================================ */

/**
 * updateSummary(durations, bestMs, worstMs)
 * ──────────────────────────────────────────
 * Updates the three summary stats at the top of the laps section.
 *
 * @param {number[]} durations - Array of all lap durations in ms
 * @param {number}   bestMs    - Fastest lap in ms
 * @param {number}   worstMs   - Slowest lap in ms
 */
function updateSummary(durations, bestMs, worstMs) {
  if (durations.length < 2) {
    lapsSummary.hidden = true;
    return;
  }

  lapsSummary.hidden = false;

  // Average = sum of all durations / number of laps
  const avgMs = Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length);

  summaryBest.textContent  = formatMs(bestMs);
  summaryWorst.textContent = formatMs(worstMs);
  summaryAvg.textContent   = formatMs(avgMs);
}


/* ================================================================
   10. PROGRESS RING ANIMATION
   ─────────────────────────────────────────
   The SVG circle fills up as each 60-second minute passes.

   HOW stroke-dasharray / stroke-dashoffset WORKS:
   ─────────────────────────────────────────────────
   stroke-dasharray sets the length of the dash-gap pattern.
   Setting it to the full circumference makes one continuous stroke.

   stroke-dashoffset shifts the pattern along the stroke path.
   • offset = circumference → stroke is invisible (fully offset/hidden)
   • offset = 0             → stroke is fully visible

   So to show X% progress:
     offset = circumference × (1 - X/100)

   We fill the ring once per minute:
     seconds into this minute = (elapsed / 1000) % 60
     progress = seconds / 60
================================================================ */

/**
 * updateProgressRing(elapsed)
 * ────────────────────────────
 * Animates the SVG ring to reflect seconds elapsed in the current minute.
 *
 * @param {number} elapsed - Total elapsed time in ms
 */
function updateProgressRing(elapsed) {
  const secondsTotal    = elapsed / 1000;
  const secondsInMinute = secondsTotal % 60;        // 0–59.999
  const progress        = secondsInMinute / 60;     // 0.0–1.0
  const offset          = RING_CIRCUMFERENCE * (1 - progress);

  progressRing.style.strokeDashoffset = offset;
}


/* ================================================================
   11. KEYBOARD SHORTCUTS
   ─────────────────────────────────────────
   Maps keyboard keys to stopwatch actions.
   Uses keydown event on the document so it works globally.

   WHY keydown INSTEAD OF keyup?
   keydown fires immediately when pressed (feels responsive).
   keyup fires when released (feels sluggish for time-sensitive actions).

   We check event.target to avoid hijacking shortcuts when the user
   is typing in an input field (there aren't any here, but good practice).
================================================================ */

/**
 * handleKeyboard(event)
 * ──────────────────────
 * Keyboard shortcut handler.
 *
 * Key bindings:
 *   Space → Start / Pause (toggle)
 *   L     → Record lap
 *   R     → Reset
 *
 * @param {KeyboardEvent} event
 */
function handleKeyboard(event) {
  // Don't intercept if user is typing in an input/textarea
  if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') return;

  // Prevent Space from scrolling the page (its default behaviour)
  if (event.key === ' ') event.preventDefault();

  switch (event.key) {
    case ' ':
      // Space toggles start/pause
      if (isRunning) {
        handlePause();
      } else {
        handleStart();
      }
      // Briefly animate the active button for feedback
      flashButton(isRunning ? btnPause : btnStart);
      break;

    case 'l':
    case 'L':
      if (!btnLap.disabled) {
        handleLap();
        flashButton(btnLap);
      }
      break;

    case 'r':
    case 'R':
      if (!btnReset.disabled) {
        handleReset();
        flashButton(btnReset);
      }
      break;
  }
}

/**
 * flashButton(btn)
 * ─────────────────
 * Briefly adds an 'active' CSS appearance to a button
 * to give visual feedback when triggered via keyboard.
 *
 * @param {HTMLButtonElement} btn - The button to flash
 */
function flashButton(btn) {
  btn.classList.add('kb-active');
  setTimeout(() => btn.classList.remove('kb-active'), 150);
}

// Attach the keyboard handler to the whole document
document.addEventListener('keydown', handleKeyboard);


/* ================================================================
   12. INITIALISATION
   ─────────────────────────────────────────
   Runs once when the script loads.
   Sets the initial state of all UI elements.
================================================================ */

/**
 * init()
 * ──────
 * Bootstrap the application.
 * Called immediately when the script is parsed.
 */
function init() {
  // Set initial display
  updateDisplay(0);
  updateButtonStates();
  updateProgressRing(0);

  // Set the SVG ring circumference (matches CSS)
  progressRing.style.strokeDasharray  = RING_CIRCUMFERENCE;
  progressRing.style.strokeDashoffset = RING_CIRCUMFERENCE;

  console.log('⏱ Stopwatch initialised.');
  console.log('Keyboard shortcuts: [Space] Start/Pause  [L] Lap  [R] Reset');
}

// Run init immediately
init();


/* ================================================================
   HOW TO IMPROVE THIS PROJECT LATER
   ──────────────────────────────────

   BEGINNER:
   ─────────
   ✓ Add a sound on each lap (AudioContext API)
   ✓ Save laps to localStorage so they survive page refresh
   ✓ Add a "copy laps to clipboard" button

   INTERMEDIATE:
   ─────────────
   ✓ Multiple named timers (tabs or a timer list)
   ✓ Countdown mode (count down from a user-set time)
   ✓ Export laps as a CSV file (Blob API)
   ✓ Swipe gestures on mobile (Touch Events API)

   ADVANCED:
   ─────────
   ✓ Web Workers for the timer (runs in a background thread,
     more accurate under heavy load)
   ✓ IndexedDB for storing many sessions
   ✓ Share a session via URL params
   ✓ PWA (Progressive Web App) — works offline, installable
================================================================ */