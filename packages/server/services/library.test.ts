import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../database/database';
import { mathResources, validateResources, mathModules } from '../catalog/math-resources';
import { createLibraryService } from './library.service';
import { englishResources } from '../catalog/english-resources';
import { politicsResources } from '../catalog/politics-resources';
import { resources } from '../catalog';

function setup(filename = ':memory:') {
    const db = openDatabase(filename);
    for (const user of ['alice', 'bob']) db.query('INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test-hash', 0);
    return { db, service: createLibraryService(db) };
}

test('expanded catalog has distinct source links and newly filled modules are searchable and collectible', () => {
    const published = resources.filter((r) => r.published);
    expect(new Set(published.map((r) => r.url.replace(/\/$/, ''))).size).toBe(published.length);
    const { db, service } = setup();
    try {
        for (const module of ['词汇', '完形填空', '新题型', '翻译']) {
            const found = service.list('alice', { subject: 'english', module }).resources;
            expect(found.length).toBeGreaterThan(0);
            expect(found.every((r) => r.module === module && r.subject === 'english')).toBe(true);
        }
        const practice = service.list('alice', { subject: 'math', module: '概率论与数理统计', type: '免费资料', stage: '冲刺', q: '参考解答' }).resources;
        expect(practice.some((r) => r.id === 'math-mit-probability-exams-001')).toBe(true);
        const id = 'english-songyixuan-cloze-001';
        service.favorite('alice', id); service.favorite('alice', id);
        expect(service.list('alice', { subject: 'english', favorites: true, module: '完形填空' }).resources.map((r) => r.id)).toEqual([id]);
        expect(service.list('bob', { subject: 'english', favorites: true }).total).toBe(0);
        service.unfavorite('alice', id);
        expect(service.list('alice', { subject: 'english', favorites: true }).total).toBe(0);
    } finally { db.close(); }
});

test('catalog rejects duplicate IDs, malformed or unsafe links, invalid enums and incomplete metadata', () => {
    const first = mathResources[0]!;
    expect(() => validateResources([first, first])).toThrow();
    for (const url of ['javascript:alert(1)', 'data:text/html,hi', '/local', 'https://user:secret@example.com']) {
        expect(() => validateResources([{ ...first, url }])).toThrow();
    }
    for (const changed of [{ module: '英语' }, { stages: [] }, { stages: ['基础', '基础'] }, { teacher: undefined }, { lastVerifiedDate: '2026-02-30' }, { order: -1 }]) {
        expect(() => validateResources([{ ...first, ...changed }])).toThrow();
    }
    for (const module of mathModules) for (const type of ['视频课程', '免费资料']) {
        expect(mathResources.some((r) => r.module === module && r.type === type && r.published)).toBe(true);
    }
});

test('validates subject/module relationships, subject-specific fields and globally unique IDs', () => {
    const math = mathResources[0]!;
    const english = englishResources[0]!;
    const politics = politicsResources[0]!;
    expect(() => validateResources([...resources, { ...english, id: math.id }])).toThrow();
    expect(() => validateResources([{ ...math, subject: 'unknown' }])).toThrow();
    expect(() => validateResources([{ ...math, module: '词汇' }])).toThrow();
    expect(() => validateResources([{ ...math, englishScope: '通用' }])).toThrow();
    expect(() => validateResources([{ ...math, examYear: null }])).toThrow();
    expect(() => validateResources([{ ...english, englishScope: undefined }])).toThrow();
    expect(() => validateResources([{ ...english, module: '高等数学' }])).toThrow();
    for (const examYear of [1999, 2101, 2026.5, '2026']) expect(() => validateResources([{ ...politics, examYear }])).toThrow();
    expect(validateResources([{ ...politics, examYear: null }])).toHaveLength(1);
});

test('scopes combinations and counts to one subject; English exam filters include common resources and politics years are exact', () => {
    const { db, service } = setup();
    try {
        expect(service.list('alice').resources.every((r) => r.subject === 'math')).toBe(true);
        expect(service.list('alice', { subject: 'english' }).catalogTotal).toBe(englishResources.length);
        expect(service.list('alice', { subject: 'english', englishScope: '英语一' }).resources.every((r) => r.englishScope !== '英语二')).toBe(true);
        expect(service.list('alice', { subject: 'english', englishScope: '英语二' }).resources.every((r) => r.englishScope !== '英语一')).toBe(true);
        expect(service.list('alice', { subject: 'english', englishScope: '通用' }).total).toBe(englishResources.filter((r) => r.published && r.englishScope === '通用').length);
        expect(service.list('alice', { subject: 'english', module: '写作', q: '25考研30个', type: '视频课程', stage: '强化', englishScope: '英语二' }).total).toBe(1);
        expect(service.list('alice', { subject: 'english', module: '完形填空', q: '不存在的题目' }).total).toBe(0);
        expect(service.list('alice', { subject: 'english', q: 'Gilbert' }).total).toBe(0);
        const yearResources = service.list('alice', { subject: 'politics', examYear: '2027' }).resources;
        expect(yearResources.some((r) => r.id === 'politics-xiaoxiurong-marx-001')).toBe(true);
        expect(yearResources.every((r) => r.examYear === 2027)).toBe(true);
        expect(service.list('alice', { subject: 'politics', examYear: '通用' }).total).toBe(politicsResources.filter((r) => r.published && r.examYear == null).length);
        expect(service.list('alice', { subject: 'politics', examYear: '2025', module: '习近平新时代中国特色社会主义思想概论' }).total).toBe(1);
        expect(service.list('alice', { subject: 'politics' }).examYears).toEqual([2027, 2026, 2025]);
    } finally { db.close(); }
});

test('retains existing math favorite rows while new subject favorites persist independently after reopening', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kaoyan-subjects-'));
    const path = join(dir, 'app.db');
    let { db, service } = setup(path);
    try {
        const oldId = mathResources[0]!.id;
        // This is the exact table/ID shape used before multi-subject catalogs.
        db.query('INSERT INTO resource_favorites VALUES (?, ?, ?)').run('alice', oldId, 1);
        service.favorite('alice', englishResources[0]!.id);
        service.favorite('alice', politicsResources[0]!.id);
        service.favorite('bob', englishResources[1]!.id);
        db.close(); db = openDatabase(path); service = createLibraryService(db);
        for (const subject of ['math', 'english', 'politics'] as const) {
            expect(service.list('alice', { subject, favorites: true }).total).toBe(1);
            expect(service.list('alice', { subject, q: 'not-found' }).favoriteTotal).toBe(1);
        }
        expect(service.list('bob', { favorites: true }).total).toBe(0);
        expect(service.list('bob', { subject: 'english', favorites: true }).resources[0]!.id).toBe(englishResources[1]!.id);
        expect(service.list('alice', { favorites: true }).resources[0]!.id).toBe(oldId);
        const hidden = createLibraryService(db, resources.map((r) => ({ ...r, published: r.subject === 'math' })));
        expect(hidden.list('alice', { subject: 'english', favorites: true }).total).toBe(0);
        expect(service.list('alice', { subject: 'english', favorites: true }).total).toBe(1);
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('combines module, type, stage, case-insensitive teacher/title/description/tag search and stable featured ordering', () => {
    const { db, service } = setup();
    try {
        expect(service.list('alice').total).toBe(mathResources.length);
        expect(service.list('alice', { q: 'GILBERT', module: '线性代数', type: '视频课程', stage: '基础' }).resources.map((r) => r.id)).toEqual(['math-linear-video-001']);
        const pdf = service.list('alice', { q: 'PDF', module: '概率论与数理统计', type: '免费资料', stage: '强化' }).resources;
        expect(pdf.some((r) => r.id === 'math-probability-notes-001')).toBe(true);
        expect(pdf.every((r) => r.module === '概率论与数理统计' && r.type === '免费资料' && r.stages.includes('强化'))).toBe(true);
        expect(service.list('alice', { q: '概率论与统计' }).total).toBe(1);
        expect(service.list('alice', { q: '英语补充课程' }).total).toBe(1);
        expect(service.list('alice', { q: '矩阵 参考解答', stage: '冲刺' }).total).toBe(1);
        expect(service.list('alice', { q: '不存在的题目', module: '线性代数' }).total).toBe(0);
        expect(service.list('alice', { module: '高等数学', stage: '冲刺', q: '不存在的题目' }).total).toBe(0);
        expect(service.list('alice').resources.slice(0, 3).every((r) => r.featured)).toBe(true);
    } finally { db.close(); }
});

test('favorites are idempotent, persist across reopen, isolate users and join latest catalog metadata', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kaoyan-library-'));
    const path = join(dir, 'app.db');
    let { db, service } = setup(path);
    try {
        const id = mathResources[0]!.id;
        service.favorite('alice', id); service.favorite('alice', id);
        expect(service.list('alice', { favorites: true }).total).toBe(1);
        expect(service.list('bob', { favorites: true }).total).toBe(0);
        expect(db.query('SELECT COUNT(*) AS n FROM resource_favorites').get()).toEqual({ n: 1 });
        service.unfavorite('bob', id);
        expect(service.list('alice', { favorites: true }).total).toBe(1);
        expect(() => service.favorite('alice', 'unknown-resource')).toThrow();
        db.close(); db = openDatabase(path); service = createLibraryService(db);
        expect(service.list('alice', { favorites: true }).resources[0]!.favorite).toBe(true);
        const updated = mathResources.map((r) => r.id === id ? { ...r, title: '改名后的课程', url: 'https://example.org/new-course' } : r);
        expect(createLibraryService(db, updated).list('alice', { favorites: true }).resources[0]).toMatchObject({ title: '改名后的课程', url: 'https://example.org/new-course' });
        const withdrawn = createLibraryService(db, updated.map((r) => ({ ...r, published: false })));
        expect(withdrawn.list('alice', { favorites: true }).total).toBe(0);
        expect(() => withdrawn.favorite('alice', id)).toThrow();
        expect(service.list('alice', { favorites: true }).total).toBe(1); // restore the same ID
        service.unfavorite('alice', id); service.unfavorite('alice', id);
        expect(service.list('alice', { favorites: true }).total).toBe(0);
        service.favorite('alice', id);
        db.query('DELETE FROM users WHERE id = ?').run('alice');
        expect(db.query('SELECT COUNT(*) AS n FROM resource_favorites').get()).toEqual({ n: 0 });
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
