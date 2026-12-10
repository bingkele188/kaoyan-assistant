import { test, expect } from 'bun:test';
import { openDatabase } from '../database/database';
import { createStudyService, daysFrom, validatePlan } from './study.service';
import type { LlmProvider } from '../providers/llm.types';
const profile = { examYear: 2027, school: '测试大学', major: '计算机', subjects: ['数学', '英语'], dailyMinutes: 120, foundation: '基础薄弱', goal: '掌握基础', examDate: '' };
function setup(mock = true) {
    const db = openDatabase(':memory:');
    for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test', 0);
    const provider: LlmProvider = { async chat() { throw new Error('must not use live model'); }, async *stream() { yield { type: 'done' }; } };
    return { db, provider, service: createStudyService(db, () => provider, mock) };
}

test('profile, preview, idempotent save, edit, completion and ownership', async () => {
    const { db, service } = setup();
    try {
        expect(service.profile('a')).toBeNull();
        service.saveProfile('a', profile);
        expect(service.profile('b')).toBeNull();
        const { draft, mock } = await service.generate('a', '2027-02-26', '英语优先');
        expect(mock).toBe(true);
        expect(draft.tasks).toHaveLength(7);
        expect(draft.tasks[6]?.date).toBe('2027-03-04');
        expect(service.list('a').plans).toHaveLength(0);
        const request = crypto.randomUUID();
        const saved = service.save('a', draft, request);
        expect(service.save('a', draft, request).id).toBe(saved.id);
        expect(service.list('a').plans).toHaveLength(1);
        expect(service.list('b').plans).toHaveLength(0);
        expect(() => service.get('b', saved.id)).toThrow();
        expect(() => service.update('b', saved.id, draft)).toThrow();
        expect(() => service.remove('b', saved.id)).toThrow();
        saved.tasks[0]!.completed = true;
        service.update('a', saved.id, saved);
        expect(service.get('a', saved.id).tasks[0]?.completed).toBe(true);
        expect(service.list('a').plans[0]?.completed).toBe(1);
        saved.tasks = saved.tasks.slice(1);
        service.update('a', saved.id, saved);
        expect(service.get('a', saved.id).tasks).toHaveLength(6);
        service.remove('a', saved.id);
        expect(service.list('a').plans).toHaveLength(0);
    } finally { db.close(); }
});

test('rejects invalid profile, overbooked days, duplicate ids and dates outside week', async () => {
    const { db, service } = setup();
    try {
        await expect(service.generate('a', '2027-01-01', '')).rejects.toMatchObject({ code: 'PROFILE_REQUIRED' });
        expect(() => service.saveProfile('a', { ...profile, dailyMinutes: -1 })).toThrow();
        expect(() => service.saveProfile('a', { ...profile, examDate: '2026-12-01' })).toThrow();
        service.saveProfile('a', profile);
        const { draft } = await service.generate('a', '2027-01-01', '');
        expect(() => validatePlan({ ...draft, tasks: [{ ...draft.tasks[0], minutes: 121 }] })).toThrow();
        expect(() => validatePlan({ ...draft, tasks: [draft.tasks[0], draft.tasks[0]] })).toThrow();
        expect(() => validatePlan({ ...draft, tasks: [{ ...draft.tasks[0], date: '2027-01-08' }] })).toThrow();
        expect(() => validatePlan({ ...draft, tasks: [{ ...draft.tasks[0], date: '2027-02-30' }] })).toThrow();
        const saved = service.save('a', draft, crypto.randomUUID());
        expect(() => service.update('a', saved.id, { ...draft, dailyMinutes: 240 })).toThrow();
        service.saveProfile('a', { ...profile, dailyMinutes: 30 });
        expect(() => service.save('a', draft, crypto.randomUUID())).toThrow();
    } finally { db.close(); }
});

test('validates real-provider structure, complete week and time budget without network', async () => {
    const { db, service, provider } = setup(false);
    try {
        service.saveProfile('a', profile);
        provider.chat = async () => ({ content: 'not JSON', model: 'test' });
        await expect(service.generate('a', '2027-01-01', '')).rejects.toMatchObject({ code: 'INVALID_MODEL_PLAN' });
        let captured = '';
        provider.chat = async (messages) => {
            captured = messages[1]!.content;
            return { content: JSON.stringify({ title: '一周复习', tasks: daysFrom('2027-01-01').map((date) => ({ date, subject: '数学', topic: '极限', content: '复习定义并练习', minutes: 60 })) }), model: 'test' };
        };
        const result = await service.generate('a', '2027-01-01', '数学优先');
        expect(result.mock).toBe(false);
        expect(result.draft.tasks).toHaveLength(7);
        expect(captured).toContain('数学优先');
        expect(captured).toContain('测试大学');
        provider.chat = async () => ({ content: JSON.stringify({ title: '无效', tasks: Array.from({ length: 7 }, () => ({ date: '2027-01-01', subject: '数学', topic: '极限', content: '练习', minutes: 60 })) }), model: 'test' });
        await expect(service.generate('a', '2027-01-01', '')).rejects.toMatchObject({ code: 'INVALID_MODEL_PLAN' });
        expect(service.list('a').plans).toHaveLength(0);
    } finally { db.close(); }
});
