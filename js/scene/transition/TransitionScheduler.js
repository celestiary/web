/**
 * A scene change with a lifecycle (design/Transitions.md): a travel to a
 * body is planned when it starts, prepared over the frames of the travel,
 * arrived at, and settled after.  Each part of the scene that has work to
 * do for the change (a body's near surface, its shaders and maps, its
 * places) adds tasks to it when it's planned, rather than each doing its
 * own work when the camera happens to come near: done then, the work landed
 * on the frame that first drew it, a shader compile and every map's upload
 * at once (Mars's first frame over a pixel took 720 ms on SwiftShader
 * against a 7 ms median, Earth's 400, the Moon's 430).
 *
 * The phases:
 *
 * - **begin**: the travel's plan, from where it arrives.  Its preparers add
 *   their tasks, and each task's `start` runs at once (the fetches, which
 *   overlap the travel).
 * - **prepare**: each frame (tick), the prepare tasks' steps, within the
 *   frame's budget: at most one GPU step a frame (a compile, a map's
 *   upload), and CPU steps until FRAME_BUDGET_MS is spent.  After a GPU
 *   step whose frame came in slow, the GPU steps rest a frame or more.
 * - **arrive**: the travel is over.  What isn't prepared is left to the
 *   frame that draws it, as before, and counted late (the report).
 * - **settle**: the settle tasks' steps, the same way, after arriving: the
 *   arrival's own work spread over frames.  Done when they are.
 *
 * A new begin cancels the change in progress: its tasks stop, and what they
 * did stays done (a compiled shader, an uploaded map).
 */


/** CPU milliseconds a frame's steps may take, all tasks together */
export const FRAME_BUDGET_MS = 4


/** GPU steps a frame (a compile started, a map uploaded) */
export const GPU_STEPS_PER_FRAME = 1


/** Changes kept for their reports */
export const HISTORY = 8


/**
 * A frame longer than this, and than SLOW_FACTOR of the machine's usual
 * frame, is slow: recorded in the report with the steps that ran before it,
 * and after a GPU step, the GPU rests.
 */
export const SLOW_FRAME_MS = 25


/** A slow frame is this many of the usual frame's time, or more */
export const SLOW_FACTOR = 1.5


/**
 * A frame's time until the machine's own is known: the usual frame, a
 * running mean of the frames that came after no GPU step, counts the frames
 * a rest lasts.  On a machine whose every frame took over SLOW_FRAME_MS
 * (SwiftShader's 50 ms), each counted slow, and the GPU rested after every
 * step: Earth's maps weren't up when it was first drawn.
 */
export const FRAME_MS = 16.7


/** The running mean's weight for a frame */
const FRAME_MEAN_WEIGHT = 0.1


/** A frame longer than this (a tab in the background) isn't in the mean */
const FRAME_MEAN_MAX_MS = 1000


/** The most frames a GPU rest lasts */
export const MAX_REST = 4


/** Slow frames kept in a change's report */
export const MAX_SLOW = 40


/**
 * @typedef {object} TransitionTask
 * @property {string} name For the report
 * @property {'prepare'|'settle'} [phase] 'prepare' by default
 * @property {boolean} [gpu] Its steps use the GPU: one such step a frame
 * @property {number} [priority] Lower first; 0 by default
 * @property {Function} [start] Run once at begin (a fetch); its throw is
 *   logged and the task dropped
 * @property {Function} [step] Run on a tick: returns true when the task is
 *   done, false (or nothing) to be called again; a task with no step is
 *   done once started.  A step returning 'idle' did nothing this tick (it
 *   waits on something), and doesn't count as the frame's GPU step.
 */


/** One scene change: its tasks and where they stand. */
export class Transition {
  /**
   * @param {string} name
   * @param {number} nowMs
   */
  constructor(name, nowMs) {
    this.name = name
    this.phase = 'prepare'
    this.startMs = nowMs
    this.arriveMs = null
    this.doneMs = null
    /** @type {Array<object>} */
    this.tasks = []
    /** @type {Array<object>} Slow frames while it ran: {atMs, ms, ran} */
    this.slow = []
  }


  /**
   * @param {TransitionTask} task
   * @returns {Transition} this
   */
  add(task) {
    this.tasks.push({
      phase: 'prepare', priority: 0, gpu: false, ...task, state: 'pending', doneMs: null, steps: 0, ms: 0, maxMs: 0,
    })
    return this
  }


  /** @returns {boolean} Whether every task of the phase is over */
  phaseDone(phase) {
    return this.tasks.every((t) => t.phase !== phase || t.state !== 'pending')
  }


  /**
   * What became of each task: for the perf overlay, the tests and the
   * console (`c.ui.transitions.last.report()`).
   *
   * @returns {object}
   */
  report() {
    const t0 = this.startMs
    return {
      name: this.name,
      phase: this.phase,
      arriveMs: this.arriveMs === null ? null : this.arriveMs - t0,
      tasks: this.tasks.map((t) => ({
        name: t.name, phase: t.phase, state: t.state, steps: t.steps,
        doneMs: t.doneMs === null ? null : t.doneMs - t0,
        ms: round1(t.ms), maxMs: round1(t.maxMs),
      })),
      slow: this.slow.map(({atMs, ms, ran}) => ({atMs: round1(atMs - t0), ms: round1(ms), ran})),
    }
  }
}


/**
 * @param {number} x
 * @returns {number} To a tenth
 */
function round1(x) {
  return Math.round(x * 10) / 10
}


/** Runs the scene's changes, one at a time, a few steps a frame. */
export default class TransitionScheduler {
  /**
   * @param {object} [opts]
   * @param {Function} [opts.now] The clock, ms
   * @param {number} [opts.budgetMs]
   * @param {number} [opts.gpuSteps]
   */
  constructor({now = () => performance.now(), budgetMs = FRAME_BUDGET_MS, gpuSteps = GPU_STEPS_PER_FRAME} = {}) {
    this.now = now
    this.budgetMs = budgetMs
    this.gpuSteps = gpuSteps
    /** @type {?Transition} The change in progress */
    this.current = null
    /** @type {?Transition} The last begun, kept for its report */
    this.last = null
    /** @type {Array<Transition>} The last few begun, oldest first */
    this.history = []
    /** @type {Array<Function>} preparer(transition, plan) */
    this.preparers = []
    // The last tick's time and the steps it ran, and the ticks the GPU
    // steps still rest.
    this._lastTick = null
    this._lastRan = []
    this._rest = 0
    /** The usual frame's time, ms (FRAME_MS) */
    this.frameMs = FRAME_MS
  }


  /**
   * Something with work for scene changes: called at each begin with the
   * transition and its plan, it adds its tasks.
   *
   * @param {Function} preparer
   */
  addPreparer(preparer) {
    this.preparers.push(preparer)
  }


  /**
   * Plan a change; the one in progress is cancelled, unless it's this one
   * settling (a travel's arrival re-aims at its body: Celestiary's
   * _restoreView after a flight), which goes on and is returned.
   *
   * @param {string} name
   * @param {object} plan What the preparers read (ThreeUi.approach's:
   *   the body, where the camera arrives)
   * @returns {Transition}
   */
  begin(name, plan) {
    if (this.current?.name === name && this.current.phase === 'settle') {
      return this.current
    }
    this.cancel()
    const transition = new Transition(name, this.now())
    transition.plan = plan
    for (const preparer of this.preparers) {
      try {
        preparer(transition, plan)
      } catch (err) {
        console.warn('[transition] a preparer failed', err)
      }
    }
    transition.tasks.sort((a, b) => a.priority - b.priority)
    for (const task of transition.tasks) {
      if (!task.start) {
        continue
      }
      try {
        task.start()
      } catch (err) {
        console.warn(`[transition] ${task.name} failed to start`, err)
        task.state = 'failed'
      }
    }
    this.current = transition
    this.last = transition
    this.history.push(transition)
    if (this.history.length > HISTORY) {
      this.history.shift()
    }
    return transition
  }


  /** The travel is over: the prepare tasks left are late, and settling starts. */
  arrive() {
    const t = this.current
    if (!t || t.phase !== 'prepare') {
      return
    }
    t.arriveMs = this.now()
    for (const task of t.tasks) {
      if (task.phase === 'prepare' && task.state === 'pending') {
        task.state = 'late'
      }
    }
    t.phase = 'settle'
    this._finishIfDone(t)
  }


  /** Stop the change in progress. */
  cancel() {
    const t = this.current
    if (!t) {
      return
    }
    for (const task of t.tasks) {
      if (task.state === 'pending') {
        task.state = 'cancelled'
      }
    }
    t.phase = 'cancelled'
    this.current = null
  }


  /**
   * A frame's share of the work: from the animation loop, before the render.
   * A frame that came in slow after one that ran a GPU step (the upload or
   * the compile landed in its render) is recorded, and the GPU steps rest
   * for as many frames as it took, up to MAX_REST: the work spread out
   * rather than a slow frame after each other.
   */
  tick() {
    const t = this.current
    const t0 = this.now()
    const gap = this._lastTick === null ? 0 : t0 - this._lastTick
    this._lastTick = t0
    const ranBefore = this._lastRan
    this._lastRan = []
    if (gap > 0 && gap < FRAME_MEAN_MAX_MS && !ranBefore.some((r) => r.gpu)) {
      this.frameMs += (gap - this.frameMs) * FRAME_MEAN_WEIGHT
    }
    if (!t) {
      return
    }
    if (gap > Math.max(SLOW_FRAME_MS, SLOW_FACTOR * this.frameMs) && ranBefore.length > 0) {
      if (t.slow.length < MAX_SLOW) {
        t.slow.push({atMs: t0, ms: gap, ran: ranBefore})
      }
      if (ranBefore.some((r) => r.gpu)) {
        this._rest = Math.min(MAX_REST, Math.floor(gap / this.frameMs) - 1)
      }
    }
    const resting = this._rest > 0
    if (resting) {
      this._rest--
    }
    let gpu = 0
    for (const task of t.tasks) {
      if (task.phase !== t.phase || task.state !== 'pending') {
        continue
      }
      if (task.gpu && (resting || gpu >= this.gpuSteps)) {
        continue
      }
      if (!task.gpu && this.now() - t0 >= this.budgetMs) {
        continue
      }
      let result = true
      const s0 = this.now()
      try {
        result = task.step ? task.step() : true
      } catch (err) {
        console.warn(`[transition] ${task.name} failed`, err)
        task.state = 'failed'
        continue
      }
      if (result !== 'idle') {
        const ms = this.now() - s0
        task.steps++
        task.ms += ms
        task.maxMs = Math.max(task.maxMs, ms)
        this._lastRan.push({name: task.name, gpu: task.gpu, ms: round1(ms)})
        if (task.gpu) {
          gpu++
        }
      }
      if (result === true) {
        task.state = 'done'
        task.doneMs = this.now()
      }
    }
    this._finishIfDone(t)
  }


  /** @param {Transition} t */
  _finishIfDone(t) {
    if (t.phase === 'settle' && t.phaseDone('settle')) {
      t.phase = 'done'
      t.doneMs = this.now()
      if (this.current === t) {
        this.current = null
      }
    }
  }
}
