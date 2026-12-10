import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { LoadingSkeleton } from '../ui/loading-skeleton';
import { BrandMark } from '../ui/brand-mark';
import { ArrowRight, CalendarDays, Check, Clock3, MessageSquare, NotebookPen, RefreshCw } from 'lucide-react';

type Task = { id: string; planId: string; planTitle: string; subject: string; topic: string; content: string; minutes: number; completed: boolean };
type Summary = { today: string; profile: { school: string; major: string; examYear: number; examDate: string; dailyMinutes: number } | null; countdown: number | null; todayTasks: Task[]; todayCompleted: number; todayMinutes: number; week: { start: string; end: string; total: number; completed: number; percent: number | null; days: { date: string; total: number; completed: number }[] }; mistakes: { total: number; pending: number; mastered: number }; planCount: number };
const errorText = (error: unknown) => axios.isAxiosError(error) ? error.response?.data?.error?.message || '加载失败，请重试。' : '加载失败，请重试。';
export default function Dashboard({ active, navigate }: { active: boolean; navigate: (tab: string) => void }) {
    const [data, setData] = useState<Summary | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [version, setVersion] = useState(0);
    const [readyVersion, setReadyVersion] = useState(-1);
    const [pending, setPending] = useState<string | null>(null);
    const lock = useRef(false);
    useEffect(() => {
        if (!active) return;
        const abort = new AbortController();
        void axios.get<Summary>('/api/dashboard', { signal: abort.signal }).then(({ data }) => { if (!abort.signal.aborted) { setData(data); setError(''); } })
            .catch((err: unknown) => { if (!abort.signal.aborted) setError(errorText(err)); })
            .finally(() => { if (!abort.signal.aborted) setReadyVersion(version); });
        const refresh = () => setVersion((value) => value + 1);
        window.addEventListener('focus', refresh);
        const timer = window.setInterval(refresh, 60000);
        return () => { abort.abort(); window.removeEventListener('focus', refresh); window.clearInterval(timer); };
    }, [active, version]);
    async function toggle(task: Task) {
        if (lock.current) return;
        lock.current = true; setBusy(true); setPending(`${task.planId}:${task.id}`); setError('');
        try {
            const response = await axios.patch<Summary>(`/api/dashboard/tasks/${task.planId}/${task.id}`, { completed: !task.completed });
            setData(response.data);
            window.dispatchEvent(new CustomEvent('study-task-updated', { detail: { planId: task.planId, taskId: task.id, completed: !task.completed } }));
        } catch (err) { setError(errorText(err)); }
        finally { setBusy(false); setPending(null); lock.current = false; }
    }
    const multiplePlans = new Set(data?.todayTasks.map((task) => task.planId)).size > 1;
    return <div className="work-page dashboard-page">
        <div className="space-y-5">
            <header className="dashboard-heading flex flex-wrap items-center justify-between gap-3"><div><h1>今天的学习安排</h1><p className="mt-2 text-sm text-slate-500">{data?.today || '学习首页'} · 今天也向目标前进一步</p></div><button disabled={busy} className="studio-refresh rounded-lg px-3 py-2 text-sm text-slate-600" onClick={() => setVersion((value) => value + 1)}><RefreshCw className="size-3.5" aria-hidden="true" />刷新进度</button></header>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
            {!data && readyVersion !== version && <LoadingSkeleton label="正在加载学习进度…" />}
            {data && <>

                <div className="dashboard-metrics">
                    {[
                        { title: '今日完成', value: `${data.todayCompleted}`, unit: `/ ${data.todayTasks.length} 项`, detail: `计划学习 ${data.todayMinutes} 分钟`, Icon: Check },
                        { title: '本周完成率', value: data.week.percent === null ? '—' : `${data.week.percent}`, unit: data.week.percent === null ? '暂无任务' : '%', detail: `完成 ${data.week.completed} / ${data.week.total} 项任务`, Icon: CalendarDays },
                        { title: '待复习错题', value: `${data.mistakes.pending}`, unit: '道', detail: `全部 ${data.mistakes.total} 道 · 已掌握 ${data.mistakes.mastered} 道`, Icon: NotebookPen },
                    ].map(({ title, value, unit, detail, Icon }) => <section key={title} className="dashboard-metric"><span className="dashboard-metric-icon"><Icon className="size-4" aria-hidden="true" /></span><div><p>{title}</p><div className="dashboard-metric-value"><strong>{value}</strong><span>{unit}</span><small>{detail}</small></div></div></section>)}
                </div>
                {data.profile && data.todayMinutes > data.profile.dailyMinutes && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">多个计划的今日任务合计超过每日可用时间，请在复习计划中调整安排。</p>}
                <div className="dashboard-main">
                    <div className="min-w-0">
                        <section className="dashboard-tasks">
                            <header className="dashboard-task-hero"><div><p className="studio-eyebrow"><i />今日学习 · {data.todayTasks.length ? `还有 ${data.todayTasks.length - data.todayCompleted} 项待完成` : '从第一份计划开始'}</p><h2>把今天的计划，一项项完成。</h2><p>不必一次走得很远，专注完成下一步就好。</p></div><BrandMark className="dashboard-hero-art" /></header>
                            <div className="dashboard-tasks-body"><div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">今日任务</h3><button onClick={() => navigate('study')} className="studio-text-link">管理计划 →</button></div>
                                {!data.todayTasks.length ? <div className="studio-empty rounded-xl bg-slate-50 p-6 text-sm text-slate-500"><p>今天还没有安排任务。</p><button onClick={() => navigate('study')} className="mt-3 text-blue-600">制定一周复习计划</button></div> : <div className="dashboard-task-list">{data.todayTasks.map((task) => <label key={`${task.planId}:${task.id}`} className={`dashboard-task ${task.completed ? 'is-complete' : 'is-todo'}`}><input type="checkbox" checked={pending === `${task.planId}:${task.id}` ? !task.completed : task.completed} disabled={busy} onChange={() => void toggle(task)} className="mt-1 size-4 shrink-0 accent-blue-600" /><span className="min-w-0 flex-1"><span className="dashboard-task-title">{task.topic}</span><span className="dashboard-task-content"><span>{task.subject}</span>{task.content}</span>{(multiplePlans || pending === `${task.planId}:${task.id}`) && <span className="dashboard-task-source">{multiplePlans ? task.planTitle : ''}{pending === `${task.planId}:${task.id}` ? ' · 保存中…' : ''}</span>}</span><span className="dashboard-task-duration"><Clock3 className="size-3" aria-hidden="true" />{task.minutes} 分钟</span></label>)}</div>}
                                <p className="dashboard-task-note"><Check className="size-3" aria-hidden="true" />勾选后自动保存，可再次点击取消完成。{!multiplePlans && data.todayTasks[0] && <span> · {data.todayTasks[0].planTitle}</span>}</p>
                            </div>
                        </section>
                        <section className="dashboard-continue"><h3>继续学习</h3><div><button onClick={() => navigate('chat')}><span className="dashboard-continue-icon"><MessageSquare className="size-5" aria-hidden="true" /></span><span><strong>进入 AI 答疑</strong><small>从一个问题开始，把知识学扎实。</small></span><ArrowRight className="size-4" aria-hidden="true" /></button><button onClick={() => navigate('mistakes')}><span className="dashboard-continue-icon"><NotebookPen className="size-5" aria-hidden="true" /></span><span><strong>复习错题本 · {data.mistakes.pending} 道待掌握</strong><small>回看易错点，让每次复习都有收获。</small></span><ArrowRight className="size-4" aria-hidden="true" /></button></div></section>
                    </div>
                    <aside className="dashboard-side">
                        <section className="dashboard-week"><div className="flex items-center justify-between gap-2"><h3>本周学习进度</h3><small>{data.week.start.slice(5).replace('-', '.')} — {data.week.end.slice(5).replace('-', '.')}</small></div><p className="dashboard-week-value">{data.week.percent ?? '—'}<span>{data.week.percent === null ? '' : '%'}</span></p><p className="dashboard-week-caption">完成 {data.week.completed} / {data.week.total} 项任务 · 按任务数量统计</p><div className="dashboard-week-bars">{data.week.days.map((day, i) => <div key={day.date} className={`dashboard-week-day ${day.date === data.today ? 'is-today' : ''}`} title={`${day.date} · ${day.total ? `${day.completed}/${day.total}` : '无任务'}`}><div><progress aria-label={`${day.date} 完成进度`} value={day.completed} max={Math.max(day.total, 1)} /></div><span>{['周一', '周二', '周三', '周四', '周五', '周六', '周日'][i]}</span><small>{day.total ? `${day.completed}/${day.total}` : '—'}</small></div>)}</div><p className="dashboard-week-foot">每一天的积累，都在靠近目标。</p></section>
                        <section className="dashboard-goal"><div><p className="studio-eyebrow">我的备考目标</p><h3>{data.profile ? `${data.profile.school} · ${data.profile.major}` : '先设置一个明确的目标'}</h3><p>{data.profile ? `${data.profile.examYear} 年考试 · 每日可用 ${data.profile.dailyMinutes} 分钟` : '完善备考档案后，可生成适合你的复习计划。'}</p><button onClick={() => navigate('study')}>{data.profile ? '调整备考档案 →' : '填写备考档案 →'}</button></div><div className="dashboard-countdown"><p>{data.countdown === null ? '考试倒计时' : data.countdown < 0 ? '设定考试日期已过' : data.countdown === 0 ? '今天是设定考试日' : '距离设定考试日期'}</p><strong>{data.countdown === null ? '待设置' : `${Math.abs(data.countdown)} 天`}</strong><small>{data.profile?.examDate || '按自行填写日期计算，不推测官方日期'}</small></div><BrandMark className="dashboard-goal-art" /></section>
                    </aside>
                </div>
            </>}
        </div>
    </div>;
}



