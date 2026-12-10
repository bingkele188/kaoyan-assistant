import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../database/database';
import { createConversationService } from './conversation.service';
import type { ChatMessage, LlmProvider } from '../providers/llm.types';

function setup(filename = ':memory:') {
    const db = openDatabase(filename);
    for (const id of ['alice', 'bob']) db.query('INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?)').run(id, id, 'unused-test-hash', 0);
    const seen: ChatMessage[][] = [];
    const provider: LlmProvider = {
        async chat(messages) { seen.push(messages); return { content: `回答${seen.length}`, model: 'test' }; },
        async *stream() { yield { type: 'done' }; },
    };
    const service = createConversationService(db, () => provider);
    return { db, service, seen, provider };
}

test('persists conversations, pairs and titles; builds ordered context without mixing conversations', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kaoyan-history-'));
    const file = join(dir, 'app.db');
    const { db, service, seen } = setup(file);
    let reopened: ReturnType<typeof openDatabase> | undefined;
    try {
        const one = service.create('alice');
        const two = service.create('alice');
        await service.send('alice', one.id, '解释极限', crypto.randomUUID());
        await service.send('alice', two.id, '英语作文', crypto.randomUUID());
        await service.send('alice', one.id, '再举个例子', crypto.randomUUID());
        expect(seen[2]?.slice(1)).toEqual([
            { role: 'user', content: '解释极限' }, { role: 'assistant', content: '回答1' }, { role: 'user', content: '再举个例子' },
        ]);
        expect(service.history('alice', one.id).messages).toHaveLength(4);
        expect(service.history('alice', one.id).conversation.title).toBe('解释极限');
        service.rename('alice', one.id, '数学复习');
        db.close(); reopened = openDatabase(file);
        const persisted = createConversationService(reopened, () => { throw new Error('must not call model'); });
        expect(persisted.history('alice', one.id).messages).toHaveLength(4);
        expect(persisted.history('alice', one.id).conversation.title).toBe('数学复习');
        expect(reopened.query('SELECT version FROM schema_migrations ORDER BY version').all()).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }, { version: 6 }, { version: 7 }, { version: 8 }]);
    } finally {
        if (reopened) reopened.close(); else db.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('all conversation operations enforce ownership and deleting cascades messages', async () => {
    const { db, service, seen } = setup();
    try {
        const one = service.create('alice');
        await service.send('alice', one.id, '数学', crypto.randomUUID());
        expect(service.list('bob').conversations).toHaveLength(0);
        expect(() => service.history('bob', one.id)).toThrow();
        expect(() => service.rename('bob', one.id, '篡改')).toThrow();
        expect(() => service.remove('bob', one.id)).toThrow();
        await expect(service.send('bob', one.id, '盗用', crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
        expect(seen).toHaveLength(1);
        service.remove('alice', one.id);
        expect(service.list('alice').conversations).toHaveLength(0);
        expect(db.query('SELECT * FROM chat_turns').all()).toHaveLength(0);
    } finally { db.close(); }
});

test('completed request replay is idempotent and conflicting content is rejected', async () => {
    const { db, service, seen } = setup();
    try {
        const one = service.create('alice');
        const request = crypto.randomUUID();
        const first = await service.send('alice', one.id, '知识点', request);
        expect(await service.send('alice', one.id, '知识点', request)).toEqual(first);
        expect(seen).toHaveLength(1);
        expect(service.history('alice', one.id).messages).toHaveLength(2);
        await expect(service.send('alice', one.id, '不同内容', request)).rejects.toMatchObject({ code: 'REQUEST_CONFLICT' });
    } finally { db.close(); }
});

test('pending lock prevents concurrent generation and deletion; crashed request eventually expires', async () => {
    const { db, provider } = setup();
    let time = 0;
    let finish!: (value: { content: string; model: string }) => void;
    provider.chat = () => new Promise((resolve) => { finish = resolve; });
    const service = createConversationService(db, () => provider, 100, () => time);
    try {
        const one = service.create('alice');
        const request = crypto.randomUUID();
        const generating = service.send('alice', one.id, '问题', request);
        expect(service.history('alice', one.id).pending).toBe(true);
        await expect(service.send('alice', one.id, '问题', request)).rejects.toMatchObject({ code: 'REQUEST_ALREADY_USED' });
        await expect(service.send('alice', one.id, '另一个', crypto.randomUUID())).rejects.toMatchObject({ code: 'CONVERSATION_BUSY' });
        expect(() => service.remove('alice', one.id)).toThrow();
        time = 10101;
        expect(service.history('alice', one.id).pending).toBe(false);
        finish({ content: '迟到的回答', model: 'test' });
        await expect(generating).rejects.toMatchObject({ code: 'REQUEST_EXPIRED' });
        expect(service.history('alice', one.id).messages[1]?.status).toBe('failed');
    } finally { db.close(); }
});

test('failed turns are preserved for display and excluded from subsequent context', async () => {
    const { db, service, provider, seen } = setup();
    try {
        const one = service.create('alice');
        await service.send('alice', one.id, '成功问题', crypto.randomUUID());
        const normal = provider.chat;
        provider.chat = async () => { throw new Error('upstream unavailable'); };
        await expect(service.send('alice', one.id, '失败问题', crypto.randomUUID())).rejects.toThrow();
        expect(service.history('alice', one.id).messages[3]?.status).toBe('failed');
        provider.chat = normal;
        await service.send('alice', one.id, '继续', crypto.randomUUID());
        expect(seen[1]?.some((message) => message.content === '失败问题')).toBe(false);
        expect(seen[1]?.[1]?.content).toBe('成功问题');
    } finally { db.close(); }
});

test('paginates pairs without gaps and caps context by complete pairs and character budget', async () => {
    const { db, service, seen } = setup();
    try {
        const one = service.create('alice');
        for (let i = 0; i < 27; i++) await service.send('alice', one.id, `问题${i}`, crypto.randomUUID());
        const recent = service.history('alice', one.id);
        expect(recent.messages).toHaveLength(50);
        expect(recent.hasMore).toBe(true);
        const earlier = service.history('alice', one.id, recent.before!);
        expect(earlier.messages).toHaveLength(4);
        expect(earlier.hasMore).toBe(false);
        expect(new Set([...earlier.messages, ...recent.messages].map((message) => message.id)).size).toBe(54);
        expect(seen[26]).toHaveLength(22); // system + 10 complete pairs + current question
        await service.send('alice', one.id, '长'.repeat(15000), crypto.randomUUID());
        const last = seen.at(-1)!;
        expect(last.reduce((sum, message) => sum + message.content.length, 0)).toBeLessThanOrEqual(16000);
    } finally { db.close(); }
});




