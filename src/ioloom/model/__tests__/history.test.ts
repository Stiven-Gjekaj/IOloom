import { commit, HISTORY_LIMIT, redo, startHistory, undo } from '../history'

describe('the undo history', () => {
  it('goes back and forward', () => {
    let h = startHistory('a')
    h = commit(h, 'b')
    h = commit(h, 'c')
    h = undo(h)
    expect(h.present).toBe('b')
    h = undo(h)
    expect(h.present).toBe('a')
    expect(undo(h)).toBe(h)
    h = redo(h)
    expect(h.present).toBe('b')
    h = redo(h)
    expect(h.present).toBe('c')
    expect(redo(h)).toBe(h)
  })

  it('clears the redo steps on a new change, and ignores a change to the same value', () => {
    let h = commit(commit(startHistory(1), 2), 3)
    h = undo(h)
    h = commit(h, 4)
    expect(h.future).toEqual([])
    expect(commit(h, h.present)).toBe(h)
  })

  it('keeps no more than the limit of steps', () => {
    let h = startHistory(0)
    for (let i = 1; i <= HISTORY_LIMIT + 10; i++) h = commit(h, i)
    expect(h.past).toHaveLength(HISTORY_LIMIT)
    expect(h.past[0]).toBe(10)
  })
})
