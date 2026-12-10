import { test, expect } from 'bun:test';
import { openDatabase } from '../database/database';
import { createDashboardService, studyCalendar } from './dashboard.service';

test('Shanghai calendar crosses midnight and computes Monday to Sunday across year boundaries', () => {
    expect(studyCalendar(Date.parse('2026-12-09T15:59:59Z')).today).toBe('2026-12-09');
    expect(studyCalendar(Date.parse('2026-12-09T16:00:00Z')).today).toBe('2026-12-10');
    const year = studyCalendar(Date.parse('2027-01-01T04:00:00Z'));
    expect(year.week[0]).toBe('2026-12-28');
    expect(year.week[6]).toBe('2027-01-03');
    expect(studyCalendar(Date.parse('2027-01-03T04:00:00Z')).week).toEqual(year.week);
});

test('dashboard aggregates only owned data, keeps empty states and saves task checks atomically', () => {
    const db = openDatabase(':memory:');
    try {
        for (const user of ['a', 'b']) db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user, user, 'test', 0);
        const service = createDashboardService(db, () => Date.parse('2026-12-09T04:00:00Z'));
        expect(service.summary('a').week.percent).toBeNull();
        expect(service.summary('a').countdown).toBeNull();
        const profile = { examYear: 2026, school: '大学', major: '计算机', subjects: ['数学'], dailyMinutes: 120, foundation: '基础', goal: '目标', examDate: '2026-12-10' };
        db.query('INSERT INTO study_profiles VALUES (?, ?)').run('a', JSON.stringify(profile));
        const planId = crypto.randomUUID(); const taskId = crypto.randomUUID();
        const task = { id: taskId, date: '2026-12-09', subject: '数学', topic: '极限', content: '练习', minutes: 30, completed: false };
        const plan = { title: '测试计划', startDate: '2026-12-07', dailyMinutes: 120, tasks: [task, { ...task, id: crypto.randomUUID(), date: '2026-12-10', completed: true }] };
        db.query('INSERT INTO study_plans VALUES (?, ?, ?, ?, ?)').run(planId, 'a', crypto.randomUUID(), JSON.stringify(plan), 0);
        const base = { title: '错题', subject: '数学', question: '题目', answer: '', notes: '', status: '复习中' };
        for (const [user, status] of [['a', '复习中'], ['a', '已掌握'], ['b', '未掌握']]) db.query('INSERT INTO mistakes (id, user_id, source_key, data, created_at) VALUES (?, ?, ?, ?, ?)').run(crypto.randomUUID(), user!, crypto.randomUUID(), JSON.stringify({ ...base, status }), 0);
        const summary = service.summary('a');
        expect(summary.countdown).toBe(1);
        expect(summary.todayTasks).toHaveLength(1);
        expect(summary.week).toMatchObject({ total: 2, completed: 1, percent: 50 });
        expect(summary.mistakes).toEqual({ total: 2, pending: 1, mastered: 1 });
        expect(service.summary('b').todayTasks).toHaveLength(0);
        expect(() => service.completeTask('b', planId, taskId, true)).toThrow();
        expect(() => service.completeTask('a', planId, crypto.randomUUID(), true)).toThrow();
        expect(service.completeTask('a', planId, taskId, true).todayCompleted).toBe(1);
        expect(service.completeTask('a', planId, taskId, true).week.completed).toBe(2);
        expect(service.completeTask('a', planId, taskId, false).todayCompleted).toBe(0);
        profile.examDate = '2026-12-09'; db.query('UPDATE study_profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(profile), 'a');
        expect(service.summary('a').countdown).toBe(0);
        profile.examDate = '2026-12-08'; db.query('UPDATE study_profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(profile), 'a');
        expect(service.summary('a').countdown).toBe(-1);
    } finally { db.close(); }
});
