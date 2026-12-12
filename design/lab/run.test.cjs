'use strict'
// Offline regression tests for the simulated run. No Google SDK or account.
const test = require('node:test')
const assert = require('node:assert/strict')
const {createRun, cases} = require('../../site/designs/lab/run.js')

const ids = files => files.map(file => file.id)
function advance(run, count=1) {
  for (let i=0; i<count; i++) {
    const {revision} = run.snapshot()
    assert.equal(run.next(revision), true)
    assert.ok(run.snapshot().revision > revision)
  }
  return run.snapshot()
}
function unchanged(run, attempt) {
  const before = run.snapshot()
  assert.equal(attempt(), false)
  assert.deepEqual(run.snapshot(), before)
}
function close(run, previous) {
  const approval = run.plan()
  assert.equal(run.confirm(approval), true)
  const end = run.snapshot()
  assert.equal(end.stage, 6)
  assert.equal(end.pending, 0)
  assert.deepEqual(end.files, previous)
  assert.deepEqual(run.plan().files, [])
  unchanged(run, () => run.confirm(approval))
  unchanged(run, () => run.next(end.revision))
  return end
}

test('Unknown scenarios fail closed. A fresh run cannot remove anything.', () => {
  for (const name of ['unknown','constructor','__proto__']) {
    assert.throws(() => createRun(1,name), /Unknown scenario/)
  }
  const run = createRun()
  assert.equal(run.snapshot().pending, 0)
  assert.deepEqual(run.plan().files, [])
  unchanged(run, () => run.confirm(run.plan()))
  unchanged(run, () => run.confirm(null))
  unchanged(run, () => run.next())
})

test('A duplicate filename carries no authority. Preview and cancel leave all files intact.', () => {
  const run = createRun(7)
  const previous = run.snapshot().files
  const start = advance(run)
  const probes = start.files.filter(f => f.name === 'probe.json')
  assert.deepEqual(probes.map(f => [f.id,f.owned]), [['prior-1',false],['R007-probe',true]])
  const plan = run.plan()
  assert.deepEqual(ids(plan.files), ['R007-probe'])
  assert.ok([plan,plan.files,...plan.files].every(Object.isFrozen))
  assert.throws(() => {plan.files[0].id='prior-1'}, TypeError)
  assert.deepEqual(run.snapshot(), start)
  // A view receives copies. Editing a view cannot create a receipt.
  start.files[0].owned = true
  start.files.at(-1).id = 'prior-1'
  start.events.length = 0
  assert.deepEqual(ids(run.plan().files), ['R007-probe'])
  assert.ok(run.snapshot().events.length)
  close(run,previous)
})

test('Only current, exact receipts qualify, including across two instances with the same serial.', () => {
  const run = createRun()
  const parallel = createRun()
  advance(run,4)
  advance(parallel,4)
  const p = run.plan()
  const [probe, sample] = p.files
  const prior = run.snapshot().files[0]
  for (const bad of [
    {}, {id:p.id, revision:p.revision}, {...p,id:'R002'}, {...p,revision:-1},
    {...p,files:[probe]}, {...p,files:[probe,sample,prior]},
    {...p,files:[probe,prior]}, {...p,files:[sample,probe]},
    {...p,files:[probe,probe]}, structuredClone(p), parallel.plan()
  ]) unchanged(run, () => run.confirm(bad))
  unchanged(run, () => run.next(p.revision))
  assert.equal(run.confirm(p),true)
  assert.equal(parallel.snapshot().pending,2)
})

test('A second tap or stale preview cannot advance a run or change the approved scope.', () => {
  const run = createRun()
  for (let i=0; i<4; i++) {
    const old = run.plan()
    advance(run)
    unchanged(run, () => run.next(old.revision))
    unchanged(run, () => run.confirm(old))
  }
  assert.deepEqual(ids(run.plan().files), ['R001-probe','R001-quota'])
})

for (const [scenario, b, c] of [['shared',true,false],['isolated',false,false],['control',true,true]]) {
  test(scenario + ' preserves separate observations for B and C through cleanup', () => {
    const run = createRun(4,scenario)
    const prior = run.snapshot().files
    const step = advance(run,2)
    assert.equal(step.seenB,b)
    assert.equal(step.seenC,null)
    const measured = advance(run,2)
    assert.equal(measured.quota,1048576)
    assert.equal(measured.pending,2)
    const end = close(run,prior)
    assert.deepEqual([end.seenB,end.seenC],[b,c])
  })
}

test('A mismatched account pauses B without a lookup. Matching the account resumes B only.', () => {
  const run = createRun(1,'denied')
  const paused = advance(run,2)
  assert.equal(paused.mismatch,true)
  assert.equal(paused.stage,1)
  assert.deepEqual([paused.seenB,paused.seenC],[null,null])
  const resumed = advance(run)
  assert.equal(resumed.mismatch,false)
  assert.equal(resumed.stage,2)
  assert.deepEqual([resumed.seenB,resumed.seenC],[true,null])
  assert.equal(resumed.pending,1)
})

test('Rechecking delayed storage keeps the same sample and invalidates the older review.', () => {
  const run = createRun(3,'delay')
  const prior = run.snapshot().files
  const waiting = advance(run,4)
  assert.deepEqual([waiting.stage,waiting.quota,waiting.pending],[3,0,2])
  const review = run.plan()
  const observed = advance(run)
  assert.deepEqual([observed.stage,observed.quota,observed.pending],[4,1048576,2])
  assert.strictEqual(run.plan().files[1],review.files[1])
  assert.deepEqual(observed.files,waiting.files)
  unchanged(run, () => run.confirm(review))
  close(run,prior)
})

test('Partial refusal requires a fresh review of the one remaining file, even on early exit.', () => {
  for (const count of [1,4]) {
    const run = createRun(9,'partial')
    const prior = run.snapshot().files
    advance(run,count)
    const first = run.plan()
    assert.equal(run.confirm(first),true)
    const partial = run.snapshot()
    assert.deepEqual([partial.stage,partial.pending,partial.retry],[5,1,true])
    assert.deepEqual(run.plan().files,[first.files.at(-1)])
    assert.deepEqual(partial.files.filter(f=>!f.owned),prior)
    unchanged(run, () => run.confirm(first))
    unchanged(run, () => run.next(partial.revision))
    close(run,prior)
  }
})

test('Early closure retains actual evidence and never fabricates missing observations.', () => {
  for (const scenario of Object.keys(cases)) {
    for (const count of [1,2,3,4]) {
      const run = createRun(2,scenario)
      const prior = run.snapshot().files
      const before = advance(run,count)
      if (scenario==='partial') assert.equal(run.confirm(run.plan()),true)
      const end = close(run,prior)
      for (const field of ['seenB','seenC','quota']) {
        assert.equal(end[field],before[field],scenario+' '+count+' '+field)
      }
    }
  }
})
