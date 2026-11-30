import { describe, it, expect } from 'vitest'
import { emptyView, hasTokenUsage, reduce, usageTotal, type HostMessage, type RunView } from './events'

const running = (runId = 'r1'): RunView => ({ ...emptyView(), runId, status: 'running' })

describe('run view reducer', () => {
  it('starts idle and empty', () => {
    expect(emptyView().status).toBe('idle')
    expect(emptyView().items).toEqual([])
  })

  it('appends a tool call as its own row', () => {
    const v = reduce(running(), {
      kind: 'event',
      run_id: 'r1',
      event: { kind: 'tool_use', name: 'read_file', brief: 'a.md' },
    })
    expect(v.items).toEqual([{ type: 'tool', name: 'read_file', brief: 'a.md' }])
  })

  it('merges consecutive text events into one row', () => {
    let v = reduce(running(), { kind: 'event', run_id: 'r1', event: { kind: 'text', text: 'he' } })
    v = reduce(v, { kind: 'event', run_id: 'r1', event: { kind: 'text', text: 'llo' } })
    expect(v.items).toEqual([{ type: 'text', text: 'hello' }])
  })

  it('starts a new text row after a tool call', () => {
    let v = reduce(running(), { kind: 'event', run_id: 'r1', event: { kind: 'text', text: 'a' } })
    v = reduce(v, {
      kind: 'event',
      run_id: 'r1',
      event: { kind: 'tool_use', name: 'read_file', brief: '' },
    })
    v = reduce(v, { kind: 'event', run_id: 'r1', event: { kind: 'text', text: 'b' } })
    expect(v.items.map((i) => i.type)).toEqual(['text', 'tool', 'text'])
  })

  it('goes terminal on done and records the turn count', () => {
    const v = reduce(running(), {
      kind: 'done',
      run_id: 'r1',
      record: { status: 'success', num_turns: 7, result: 'done' },
    })
    expect(v.status).toBe('success')
    expect(v.turns).toBe(7)
    expect(v.result).toBe('done')
  })

  it('carries structured usage on completion and computes bucket totals when reported_total_tokens is zero', () => {
    // Antigravity CLI reports input_tokens + cache_read_tokens + output_tokens
    // as mutually exclusive buckets with reported_total_tokens left at 0.
    const usage = {
      model: 'gemini-4-carbon-high',
      input_tokens: 2651,
      cache_read_tokens: 8011,
      cache_write_tokens: 0,
      output_tokens: 39,
      reasoning_tokens: 12,
      reported_total_tokens: 0,
    }
    const v = reduce(running(), {
      kind: 'done',
      run_id: 'r1',
      record: { status: 'success', usage },
    })
    expect(v.usage).toEqual(usage)
    expect(hasTokenUsage(usage)).toBe(true)
    expect(usageTotal(usage)).toBe(2651 + 8011 + 39)
  })

  it('surfaces the markdown a run produced', () => {
    const v = reduce(running(), {
      kind: 'done',
      run_id: 'r1',
      record: { status: 'success', result: 'ok', artifacts: ['answers/a.md'] },
    })
    expect(v.artifacts).toEqual(['answers/a.md'])
  })

  it('has no artifacts when the run produced none', () => {
    const v = reduce(running(), {
      kind: 'done',
      run_id: 'r1',
      record: { status: 'success', result: 'ok' },
    })
    expect(v.artifacts).toEqual([])
  })

  it('carries a failure through to the view', () => {
    const v = reduce(running(), {
      kind: 'done',
      run_id: 'r1',
      record: { status: 'timeout', result: 'took too long' },
    })
    expect(v.status).toBe('timeout')
    expect(v.result).toBe('took too long')
  })

  it('ignores messages from a different run', () => {
    const before = running()
    const after = reduce(before, {
      kind: 'event',
      run_id: 'OTHER',
      event: { kind: 'text', text: 'stray' },
    })
    expect(after).toBe(before)
  })

  it('accepts messages before the run id is known', () => {
    const v = reduce(emptyView(), {
      kind: 'event',
      run_id: 'r1',
      event: { kind: 'text', text: 'early' },
    })
    expect(v.items).toEqual([{ type: 'text', text: 'early' }])
  })

  it('surfaces a busy rejection', () => {
    const v = reduce(running(), {
      kind: 'busy',
      run_id: 'r1',
      holder: { run_id: 'r0', pid: 1, started_at: 'x' },
    })
    expect(v.status).toBe('busy')
  })

  it('drops system events rather than showing them as rows', () => {
    const v = reduce(running(), {
      kind: 'event',
      run_id: 'r1',
      event: { kind: 'system', subtype: 'init' },
    })
    expect(v.items).toEqual([])
  })
})

describe('permission events', () => {
  const run = (...msgs: HostMessage[]) => msgs.reduce(reduce, { ...emptyView(), runId: 'R1' })

  it('records a permission decision as its own row', () => {
    const v = run({
      kind: 'event',
      run_id: 'R1',
      event: { kind: 'permission', tool: 'call-7', decision: 'rejected' },
    })
    expect(v.items).toEqual([{ type: 'permission', tool: 'call-7', decision: 'rejected' }])
  })

  it('keeps rendering when the backend sends a kind this build does not know', () => {
    const v = run(
      { kind: 'event', run_id: 'R1', event: { kind: 'text', text: 'hi' } },
      // A variant added by a newer backend.
      { kind: 'event', run_id: 'R1', event: { kind: 'plan', items: [] } } as unknown as HostMessage,
      { kind: 'event', run_id: 'R1', event: { kind: 'text', text: ' there' } },
    )
    expect(v.items).toEqual([{ type: 'text', text: 'hi there' }])
  })

  it('merges streamed text but never merges across a permission row', () => {
    const v = run(
      { kind: 'event', run_id: 'R1', event: { kind: 'text', text: 'a' } },
      { kind: 'event', run_id: 'R1', event: { kind: 'permission', tool: 'c1', decision: 'allowed' } },
      { kind: 'event', run_id: 'R1', event: { kind: 'text', text: 'b' } },
    )
    expect(v.items).toEqual([
      { type: 'text', text: 'a' },
      { type: 'permission', tool: 'c1', decision: 'allowed' },
      { type: 'text', text: 'b' },
    ])
  })
})
