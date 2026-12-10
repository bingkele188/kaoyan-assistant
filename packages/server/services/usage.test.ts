import { test, expect } from 'bun:test';
import { openDatabase } from '../database/database';
import { createUsageService } from './usage.service';
import type { LlmProvider } from '../providers/llm.types';
const provider = (): LlmProvider => ({ async chat() { return { model: 'test', content: 'answer', usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 } }; }, async *stream() { yield { type: 'delta', text: 'answer' }; yield { type: 'done', usage: { totalTokens: 15 } }; } });
function setup(limit = 2, mock = false) {
    const db = openDatabase(':memory:');
    for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test', 0);
    let time = Date.parse('2026-12-09T15:59:00Z');
    const usage = createUsageService(db, { limit, concurrent: 1, timeoutMs: 1000, mock }, () => time);
    return { db, usage, advance(ms: number) { time += ms; } };
}

test('shared daily quota records reported tokens, separates users and resets at Shanghai midnight', async () => {
    const { db, usage, advance } = setup();
    try {
        await usage.wrap('a', provider()).chat([]);
        for await (const _event of usage.wrap('a', provider()).stream([])) { /* consume */ }
        expect(usage.summary('a')).toMatchObject({ used: 2, remaining: 0, completed: 2, totalTokens: 30, reportedCalls: 2 });
        await expect(usage.wrap('a', provider()).chat([])).rejects.toMatchObject({ code: 'DAILY_LIMIT_EXCEEDED' });
        expect(usage.summary('b').used).toBe(0);
        advance(60000);
        expect(usage.summary('a')).toMatchObject({ day: '2026-12-10', remaining: 2, used: 0 });
        await usage.wrap('a', provider()).chat([]);
        expect(usage.summary('a').used).toBe(1);
    } finally { db.close(); }
});

test('atomic reservations enforce per-user and global concurrency without charging rejected calls', async () => {
    const { db, usage } = setup();
    let release!: (value: { model: string; content: string }) => void;
    const slow = provider(); slow.chat = () => new Promise((resolve) => { release = resolve; });
    try {
        const pending = usage.wrap('a', slow).chat([]);
        await expect(usage.wrap('a', provider()).chat([])).rejects.toMatchObject({ code: 'USER_MODEL_BUSY' });
        await expect(usage.wrap('b', provider()).chat([])).rejects.toMatchObject({ code: 'MODEL_BUSY' });
        expect(usage.summary('a').used).toBe(1);
        expect(usage.summary('b').used).toBe(0);
        release({ model: 'test', content: 'done' }); await pending;
        await usage.wrap('b', provider()).chat([]);
        expect(usage.summary('b').used).toBe(1);
    } finally { db.close(); }
});

test('failure and cancellation count attempts, release locks, and do not invent token counts', async () => {
    const { db, usage } = setup(5);
    try {
        const failure = provider(); failure.chat = async () => { throw new Error('upstream error'); };
        await expect(usage.wrap('a', failure).chat([])).rejects.toThrow();
        const abort = new AbortController();
        const cancelled = provider(); cancelled.chat = async () => { abort.abort(); abort.signal.throwIfAborted(); throw new Error(); };
        await expect(usage.wrap('a', cancelled).chat([], { signal: abort.signal })).rejects.toThrow();
        const truncated = provider(); truncated.stream = async function* () { yield { type: 'delta', text: 'partial' }; };
        await expect((async () => { for await (const _event of usage.wrap('a', truncated).stream([])) {} })()).rejects.toMatchObject({ code: 'LLM_INCOMPLETE' });
        expect(usage.summary('a')).toMatchObject({ used: 3, failed: 2, cancelled: 1, active: 0, reportedCalls: 0, totalTokens: 0 });
    } finally { db.close(); }
});

test('stale reservations expire and mock mode does not reserve or report simulated tokens', async () => {
    const { db, usage, advance } = setup();
    let release!: (value: { model: string; content: string }) => void;
    const slow = provider(); slow.chat = () => new Promise((resolve) => { release = resolve; });
    try {
        const pending = usage.wrap('a', slow).chat([]);
        advance(11001);
        expect(usage.summary('a')).toMatchObject({ failed: 1, active: 0, used: 1 });
        release({ model: 'test', content: 'late' }); await pending;
        expect(usage.summary('a').failed).toBe(1);
    } finally { db.close(); }
    const mock = setup(2, true);
    try { await mock.usage.wrap('a', provider()).chat([]); expect(mock.usage.summary('a')).toMatchObject({ mock: true, used: 0, totalTokens: 0 }); }
    finally { mock.db.close(); }
});
