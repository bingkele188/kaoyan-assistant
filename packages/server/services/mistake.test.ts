import { test, expect } from 'bun:test';
import { openDatabase } from '../database/database';
import { createMistakeService } from './mistake.service';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('mistake search combines filters across pages, treats wildcard text literally and returns owned global counts', () => {
    const db = openDatabase(':memory:');
    try {
        for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?,?,?,?)').run(user, user, 'test', 0);
        const service = createMistakeService(db);
        const base = { title: '极限练习', subject: '数学一', question: '求函数极限', answer: '使用泰勒展开', notes: '检查高阶项', status: '未掌握' };
        const old = service.create('a', { ...base, notes: '唯一笔记 Token_100%' }, crypto.randomUUID());
        for (let i = 0; i < 22; i++) service.create('a', { ...base, title: `练习${i}`, status: i % 2 ? '复习中' : '已掌握' }, crypto.randomUUID());
        service.create('b', { ...base, notes: '仅另一个账号可见' }, crypto.randomUUID());
        expect(service.list('a').hasMore).toBe(true);
        expect(service.list('a', '数学一', '未掌握', 0, 'token_100%').mistakes.map((m) => m.id)).toEqual([old.id]);
        expect(service.list('a', '英语二', '', 0, 'Token').mistakes).toHaveLength(0);
        expect(service.list('a', '', '', 0, '泰勒').mistakes).toHaveLength(20);
        expect(service.list('a', '', '', 20, '泰勒').mistakes).toHaveLength(3);
        expect(service.list('a', '', '', 0, '另一个账号').mistakes).toHaveLength(0);
        expect(service.list('a', '', '', 0, '不存在').stats).toEqual({ total: 23, pending: 12, mastered: 11 });
        service.update('a', old.id, { ...old, status: '已掌握' });
        expect(service.list('a').stats).toEqual({ total: 23, pending: 11, mastered: 12 });
        service.remove('a', old.id);
        expect(service.list('a').stats).toEqual({ total: 22, pending: 11, mastered: 11 });
        expect(service.list('b').stats).toEqual({ total: 1, pending: 1, mastered: 0 });
    } finally { db.close(); }
});

test('bulk deletion validates IDs, enforces ownership atomically and persists only the selected removals', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kaoyan-bulk-mistakes-'));
    const file = join(dir, 'app.db');
    let db = openDatabase(file);
    try {
        for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test', 0);
        let service = createMistakeService(db);
        const content = { title: '极限练习', subject: '数学一', question: '求极限', answer: '参考解析', notes: '个人笔记', status: '未掌握' };
        const one = service.create('a', content, crypto.randomUUID());
        const two = service.create('a', { ...content, title: '第二题' }, crypto.randomUUID());
        const keep = service.create('a', { ...content, title: '保留题目' }, crypto.randomUUID());
        const other = service.create('b', content, crypto.randomUUID());
        for (const ids of [[], [one.id, one.id], ['invalid'], Array.from({ length: 101 }, () => crypto.randomUUID())]) {
            expect(() => service.removeMany('a', ids)).toThrow();
        }
        expect(() => service.removeMany('a', [one.id, other.id])).toThrow();
        expect(service.get('a', one.id).notes).toBe('个人笔记');
        expect(service.get('b', other.id).answer).toBe('参考解析');
        expect(() => service.removeMany('a', [one.id, crypto.randomUUID()])).toThrow();
        expect(service.list('a').mistakes).toHaveLength(3);
        expect(service.removeMany('a', [one.id, two.id])).toEqual({ deleted: 2 });
        db.close(); db = openDatabase(file); service = createMistakeService(db);
        expect(service.list('a').mistakes.map((entry) => entry.id)).toEqual([keep.id]);
        expect(service.list('b').mistakes.map((entry) => entry.id)).toEqual([other.id]);
        expect(() => service.removeMany('a', [keep.id, one.id])).toThrow();
        expect(service.get('a', keep.id).title).toBe('保留题目');
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('mistakes isolate ownership, retain chat snapshots and support filtering and review', () => {
    const db = openDatabase(':memory:');
    try {
        for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test', 0);
        const service = createMistakeService(db);
        const conversation = crypto.randomUUID(); const request = crypto.randomUUID();
        db.query('INSERT INTO conversations VALUES (?, ?, ?, ?, ?)').run(conversation, 'a', 'test', 0, 0);
        db.query("INSERT INTO chat_turns (request_id, conversation_id, prompt, answer, status, started_at, expires_at) VALUES (?, ?, ?, ?, 'completed', 0, 0)").run(request, conversation, '求极限', '解析');
        const collected = service.collect('a', conversation, request, '数学一');
        expect(service.collect('a', conversation, request, '数学一').id).toBe(collected.id);
        expect(() => service.collect('b', conversation, request, '数学一')).toThrow();
        expect(() => service.get('b', collected.id)).toThrow();
        expect(() => service.update('b', collected.id, collected)).toThrow();
        expect(() => service.review('b', collected.id)).toThrow();
        expect(() => service.remove('b', collected.id)).toThrow();
        expect(service.list('b').mistakes).toHaveLength(0);
        db.query('DELETE FROM conversations WHERE id = ?').run(conversation);
        expect(service.get('a', collected.id).answer).toBe('解析');
        service.update('a', collected.id, { ...collected, status: '复习中', notes: '注意定义' });
        expect(service.list('a', '数学一', '复习中').mistakes).toHaveLength(1);
        expect(service.list('a', '', '已掌握').mistakes).toHaveLength(0);
        expect(service.review('a', collected.id).reviewCount).toBe(1);
        expect(service.review('a', collected.id).lastReviewedAt).toBeGreaterThan(0);
        const token = crypto.randomUUID();
        const manual = service.create('a', { ...collected, title: '手动题' }, token);
        expect(service.create('a', { ...collected, title: '手动题' }, token).id).toBe(manual.id);
        expect(() => service.create('a', { ...collected, question: '' }, crypto.randomUUID())).toThrow();
        service.remove('a', collected.id);
        expect(() => service.get('a', collected.id)).toThrow();
    } finally { db.close(); }
});

 test('follow-up collections include earlier conditions, repair legacy snapshots, and preserve edits', () => {
    const db = openDatabase(':memory:');
    try {
        db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run('a', 'a', 'test', 0);
        const service = createMistakeService(db);
        const conversation = crypto.randomUUID(); const first = crypto.randomUUID(); const next = crypto.randomUUID();
        db.query('INSERT INTO conversations VALUES (?, ?, ?, ?, ?)').run(conversation, 'a', '极限', 0, 0);
        const insert = db.query("INSERT INTO chat_turns (request_id, conversation_id, prompt, answer, status, started_at, expires_at) VALUES (?, ?, ?, ?, 'completed', 0, 0)");
        insert.run(first, conversation, '求 sin(3x)/x 在 x趋于0 的极限', '结果为3');
        insert.run(next, conversation, '分母改成2x呢？', '结果为3/2');
        const saved = service.collect('a', conversation, next, '数学一');
        expect(saved.question).toContain('sin(3x)/x');
        expect(saved.question).toContain('x趋于0');
        expect(saved.question).toContain('分母改成2x');
        db.query('UPDATE mistakes SET data = ? WHERE id = ?').run(JSON.stringify({ ...saved, question: '分母改成2x呢？' }), saved.id);
        expect(service.get('a', saved.id).question).toContain('sin(3x)/x');
        service.update('a', saved.id, { ...saved, question: '手动补全的题目' });
        expect(service.get('a', saved.id).question).toBe('手动补全的题目');
        db.query('DELETE FROM conversations WHERE id = ?').run(conversation);
        expect(service.get('a', saved.id).answer).toBe('结果为3/2');
    } finally { db.close(); }
});

test('separates mixed subjects, bounds follow-up context and repairs old broad snapshots', () => {
    const db = openDatabase(':memory:');
    try {
        db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run('a', 'a', 'test', 0);
        const service = createMistakeService(db);
        const conversation = crypto.randomUUID();
        db.query('INSERT INTO conversations VALUES (?, ?, ?, ?, ?)').run(conversation, 'a', 'test', 0, 0);
        const prompts = ['求sin(3x)/x的极限', '如果分母改成2x呢？', '改革开放怎么翻译', '给我几句六级作文长难句', '再解释一下这个句子的语法'];
        const ids = prompts.map(() => crypto.randomUUID());
        prompts.forEach((prompt, index) => db.query("INSERT INTO chat_turns (request_id, conversation_id, prompt, answer, status, started_at, expires_at) VALUES (?, ?, ?, ?, 'completed', 0, 0)").run(ids[index]!, conversation, prompt, `解析${index}`));
        const translation = service.collect('a', conversation, ids[2]!, '英语');
        expect(translation.question).toBe(prompts[2]!);
        expect(translation.title).toBe(prompts[2]!);
        const sentences = service.collect('a', conversation, ids[3]!, '英语');
        expect(sentences.question).toBe(prompts[3]!);
        const follow = service.collect('a', conversation, ids[4]!, '英语');
        expect(follow.question).toContain(prompts[3]!);
        expect(follow.question).not.toContain(prompts[2]!);
        expect(follow.question).not.toContain('sin(3x)');
        const math = service.collect('a', conversation, ids[1]!, '数学');
        expect(math.question).toContain(prompts[0]!);
        const parts = [0, 1].map((i) => `提问：${prompts[i]}\n\n回答：解析${i}`);
        const legacy = `## 当前题目与追问\n\n${prompts[2]}\n\n## 前文条件与推导（按时间顺序）\n\n${parts.join('\n\n---\n\n')}`;
        db.query('UPDATE mistakes SET data = ? WHERE id = ?').run(JSON.stringify({ ...translation, question: legacy, title: `${prompts[0]} → ${prompts[2]}` }), translation.id);
        const repaired = service.get('a', translation.id);
        expect(repaired.question).toBe(prompts[2]!);
        expect(repaired.title).toBe(prompts[2]!);
    } finally { db.close(); }
});

