import {describe, expect, it} from 'bun:test'
import TransitionScheduler, {HISTORY} from './TransitionScheduler.js'


/** @returns {object} A scheduler on a clock the test moves */
function scheduler(opts = {}) {
  const clock = {ms: 0}
  const s = new TransitionScheduler({now: () => clock.ms, ...opts})
  return {s, clock}
}


describe('TransitionScheduler', () => {
  it('starts each task at begin, priority first, and runs the preparers', () => {
    const {s} = scheduler()
    const order = []
    s.addPreparer((t, plan) => {
      t.add({name: 'b', priority: 2, start: () => order.push(`b:${plan.x}`)})
      t.add({name: 'a', priority: 1, start: () => order.push(`a:${plan.x}`)})
    })
    const t = s.begin('travel', {x: 7})
    expect(order).toEqual(['a:7', 'b:7'])
    expect(t.phase).toBe('prepare')
    expect(s.current).toBe(t)
  })

  it('runs at most one GPU step a tick, and steps until done', () => {
    const {s} = scheduler()
    let a = 0
    let b = 0
    s.addPreparer((t) => {
      t.add({name: 'a', gpu: true, step: () => ++a >= 2})
      t.add({name: 'b', gpu: true, step: () => ++b >= 1})
    })
    const t = s.begin('travel', {})
    s.tick()
    expect([a, b]).toEqual([1, 0])
    s.tick()
    expect([a, b]).toEqual([2, 0])
    expect(t.tasks[0].state).toBe('done')
    s.tick()
    expect(b).toBe(1)
    expect(t.phaseDone('prepare')).toBe(true)
  })

  it('doesn\'t count an idle step as the frame\'s GPU step', () => {
    const {s} = scheduler()
    let b = 0
    s.addPreparer((t) => {
      t.add({name: 'waits', gpu: true, step: () => 'idle'})
      t.add({name: 'b', gpu: true, step: () => ++b > 0})
    })
    const t = s.begin('travel', {})
    s.tick()
    expect(b).toBe(1)
    expect(t.tasks[0].state).toBe('pending')
    expect(t.tasks[0].steps).toBe(0)
  })

  it('stops the CPU steps once the frame has spent its budget', () => {
    const {s, clock} = scheduler({budgetMs: 4})
    const ran = []
    s.addPreparer((t) => {
      t.add({name: 'slow', step: () => {
        ran.push('slow'); clock.ms += 5
        return true
      }})
      t.add({name: 'next', step: () => ran.push('next') > 0})
    })
    s.begin('travel', {})
    s.tick()
    expect(ran).toEqual(['slow'])
    s.tick()
    expect(ran).toEqual(['slow', 'next'])
  })

  it('counts what the arrival finds unprepared as late, then settles', () => {
    const {s, clock} = scheduler()
    let settled = false
    s.addPreparer((t) => {
      t.add({name: 'never', step: () => false})
      t.add({name: 'after', phase: 'settle', step: () => {
        settled = true
        return true
      }})
    })
    const t = s.begin('travel', {})
    s.tick()
    expect(settled).toBe(false)
    clock.ms = 30
    s.arrive()
    expect(t.tasks.find((x) => x.name === 'never').state).toBe('late')
    expect(t.report().arriveMs).toBe(30)
    s.tick()
    expect(settled).toBe(true)
    expect(t.phase).toBe('done')
    expect(s.current).toBeNull()
    expect(s.last).toBe(t)
  })

  it('is done at the arrival with nothing to settle', () => {
    const {s} = scheduler()
    const t = s.begin('travel', {})
    s.arrive()
    expect(t.phase).toBe('done')
    expect(s.current).toBeNull()
  })

  it('cancels the change in progress at a new begin', () => {
    const {s} = scheduler()
    s.addPreparer((t) => t.add({name: 'x', step: () => false}))
    const first = s.begin('travel:a', {})
    const second = s.begin('travel:b', {})
    expect(first.phase).toBe('cancelled')
    expect(first.tasks[0].state).toBe('cancelled')
    expect(s.current).toBe(second)
    s.cancel()
    expect(second.phase).toBe('cancelled')
    expect(s.current).toBeNull()
  })

  it('keeps settling when the arrival re-aims at the same place', () => {
    const {s} = scheduler()
    s.addPreparer((t) => t.add({name: 'x', phase: 'settle', step: () => false}))
    const t = s.begin('travel:a', {})
    s.arrive()
    expect(s.begin('travel:a', {})).toBe(t)
    expect(t.phase).toBe('settle')
    expect(s.begin('travel:b', {})).not.toBe(t)
  })

  it('drops a task whose start or step throws, and goes on', () => {
    const {s} = scheduler()
    const warn = console.warn
    console.warn = () => {}
    try {
      s.addPreparer((t) => {
        t.add({name: 'bad start', start: () => {
          throw new Error('x')
        }})
        t.add({name: 'bad step', step: () => {
          throw new Error('y')
        }})
        t.add({name: 'good', step: () => true})
      })
      const t = s.begin('travel', {})
      s.tick()
      expect(t.tasks.map((x) => x.state)).toEqual(['failed', 'failed', 'done'])
    } finally {
      console.warn = warn
    }
  })

  it('keeps the last few for their reports', () => {
    const {s} = scheduler()
    for (let i = 0; i < HISTORY + 3; i++) {
      s.begin(`travel:${i}`, {})
    }
    expect(s.history.length).toBe(HISTORY)
    expect(s.history.at(-1).name).toBe(`travel:${HISTORY + 2}`)
  })
})
