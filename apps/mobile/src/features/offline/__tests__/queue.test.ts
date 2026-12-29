import {
  MAX_ATTEMPTS, backoffMs, deserializeQueue, dueOperations, enqueue,
  makeOperation, markFailed, markSucceeded, retryFailed, serializeQueue, summarize,
} from '../queue';

const op = (id: string, now = 1000, coalesceKey?: string) =>
  makeOperation('flashcard.review', { cardId: id, grade: 4 }, { id, now, coalesceKey });

describe('offline sync queue', () => {
  it('enqueues in order and ignores duplicate ids (idempotency)', () => {
    let q = enqueue([], op('a'));
    q = enqueue(q, op('b', 2000));
    q = enqueue(q, op('a', 3000));
    expect(q.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('coalesces pending autosaves by key, keeping the original id', () => {
    let q = enqueue([], makeOperation('exam.autosave', { answers: { q1: 'a' } },
      { id: 's1', now: 1000, coalesceKey: 'exam:1' }));
    q = enqueue(q, makeOperation('exam.autosave', { answers: { q1: 'b' } },
      { id: 's2', now: 2000, coalesceKey: 'exam:1' }));
    expect(q).toHaveLength(1);
    expect(q[0].id).toBe('s1');
    expect(q[0].payload).toEqual({ answers: { q1: 'b' } });
  });

  it('does not coalesce into a failed op (it must be retried as-is)', () => {
    let q = enqueue([], op('a', 1000, 'k'));
    q = markFailed(q, ['a'], 'boom', 1000);
    q = enqueue(q, op('b', 2000, 'k'));
    expect(q.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('dueOperations returns oldest first and respects backoff/dead', () => {
    let q = [op('b', 2000), op('a', 1000), op('c', 500)];
    q = markFailed(q, ['c'], 'offline', 500); // nextAttemptAt = 500 + 5s
    expect(dueOperations(q, 3000).map((o) => o.id)).toEqual(['a', 'b']);
    expect(dueOperations(q, 6000).map((o) => o.id)).toEqual(['c', 'a', 'b']);
  });

  it('backoff doubles and caps at 5 minutes', () => {
    expect(backoffMs(0)).toBe(0);
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(3)).toBe(20_000);
    expect(backoffMs(20)).toBe(300_000);
  });

  it('markFailed dead-letters after MAX_ATTEMPTS; retryFailed revives', () => {
    let q = [op('a')];
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) q = markFailed(q, ['a'], 'x', 1000);
    expect(q[0].status).toBe('dead');
    expect(q[0].attempts).toBe(MAX_ATTEMPTS);
    expect(dueOperations(q, Number.MAX_SAFE_INTEGER)).toHaveLength(0);
    q = retryFailed(q, 5000);
    expect(q[0]).toMatchObject({ status: 'pending', attempts: 0, nextAttemptAt: 5000 });
    expect(dueOperations(q, 5000)).toHaveLength(1);
  });

  it('markSucceeded removes only acknowledged ops', () => {
    const q = markSucceeded([op('a'), op('b'), op('c')], ['a', 'c']);
    expect(q.map((o) => o.id)).toEqual(['b']);
  });

  it('summarize counts by status', () => {
    let q = [op('a'), op('b'), op('c')];
    q = markFailed(q, ['b'], 'x', 1000);
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) q = markFailed(q, ['c'], 'x', 1000);
    expect(summarize(q)).toEqual({ pending: 1, failed: 1, dead: 1, total: 3 });
  });

  it('serialize/deserialize round-trips and drops malformed entries', () => {
    const q = [op('a'), { ...op('b'), status: 'failed' as const, attempts: 2, lastError: 'net' }];
    expect(deserializeQueue(serializeQueue(q))).toEqual(q);
    expect(deserializeQueue(null)).toEqual([]);
    expect(deserializeQueue('not json')).toEqual([]);
    expect(deserializeQueue(JSON.stringify([
      { id: 'ok', type: 'exam.submit', payload: { attemptId: '1' } },
      { id: 'bad-type', type: 'nope', payload: {} },
      { type: 'exam.submit', payload: {} },
      'garbage',
    ]))).toHaveLength(1);
  });
});
