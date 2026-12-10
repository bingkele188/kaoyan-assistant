import type { Database } from 'bun:sqlite';
import { profileSchema, validatePlan } from './study.service';
import { AppError } from '../errors/app-error';

export function studyCalendar(now = Date.now()) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const date = new Date(today + 'T00:00:00Z');
    const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000;
    return { today, week: Array.from({ length: 7 }, (_, i) => new Date(monday + i * 86400000).toISOString().slice(0, 10)) };
}
export function createDashboardService(db: Database, clock = Date.now) {
    return {
        summary(user: string) {
            const { today, week } = studyCalendar(clock());
            const saved = db.query<{ data: string }, [string]>('SELECT data FROM study_profiles WHERE user_id = ?').get(user);
            const profile = saved ? profileSchema.parse(JSON.parse(saved.data)) : null;
            const countdown = profile?.examDate ? Math.round((Date.parse(profile.examDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000) : null;
            const plans = db.query<{ id: string; data: string }, [string]>('SELECT id, data FROM study_plans WHERE user_id = ?').all(user);
            const tasks = plans.flatMap((row) => { const plan = validatePlan(JSON.parse(row.data)); return plan.tasks.map((task) => ({ ...task, planId: row.id, planTitle: plan.title })); });
            const todayTasks = tasks.filter((task) => task.date === today).sort((a, b) => Number(a.completed) - Number(b.completed) || a.subject.localeCompare(b.subject, 'zh-CN') || a.id.localeCompare(b.id));
            const weekly = week.map((date) => { const items = tasks.filter((task) => task.date === date); return { date, total: items.length, completed: items.filter((task) => task.completed).length }; });
            const total = weekly.reduce((sum, day) => sum + day.total, 0);
            const completed = weekly.reduce((sum, day) => sum + day.completed, 0);
            const mistakes = db.query<{ total: number; pending: number; mastered: number }, [string]>(`SELECT COUNT(*) AS total, COALESCE(SUM(json_extract(data, '$.status') != '已掌握'), 0) AS pending, COALESCE(SUM(json_extract(data, '$.status') = '已掌握'), 0) AS mastered FROM mistakes WHERE user_id = ?`).get(user)!;
            return {
                today, profile: profile ? { school: profile.school, major: profile.major, examYear: profile.examYear, examDate: profile.examDate, dailyMinutes: profile.dailyMinutes } : null,
                countdown, todayTasks, todayCompleted: todayTasks.filter((task) => task.completed).length,
                todayMinutes: todayTasks.reduce((sum, task) => sum + task.minutes, 0),
                week: { start: week[0], end: week[6], total, completed, percent: total ? Math.round(completed / total * 100) : null, days: weekly },
                mistakes, planCount: plans.length,
            };
        },
        completeTask(user: string, planId: string, taskId: string, completed: boolean) {
            db.transaction(() => {
                const row = db.query<{ data: string }, [string, string]>('SELECT data FROM study_plans WHERE user_id = ? AND id = ?').get(user, planId);
                if (!row) throw new AppError(404, 'PLAN_NOT_FOUND', '计划不存在或无权访问。');
                const plan = validatePlan(JSON.parse(row.data));
                const task = plan.tasks.find((item) => item.id === taskId);
                if (!task) throw new AppError(404, 'TASK_NOT_FOUND', '任务不存在。');
                task.completed = completed;
                db.query('UPDATE study_plans SET data = ? WHERE user_id = ? AND id = ?').run(JSON.stringify(plan), user, planId);
            })();
            return this.summary(user);
        },
    };
}
