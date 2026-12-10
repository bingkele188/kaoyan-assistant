import { CompactSelect } from '../ui/compact-select';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { DurationSelect, SubjectFields, TaskSubjectSelect } from './StudyFields';
import { LoadingSkeleton } from '../ui/loading-skeleton';
import { ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal, Clock3, Pencil, ArrowUpRight } from 'lucide-react';

type Profile = { examYear: number; school: string; major: string; subjects: string[]; dailyMinutes: number; foundation: string; goal: string; examDate: string };
type Task = { id: string; date: string; subject: string; topic: string; content: string; minutes: number; completed: boolean };
type Plan = { id?: string; title: string; startDate: string; dailyMinutes: number; tasks: Task[] };
type Summary = { id: string; title: string; startDate: string; total: number; completed: number };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const initial: Profile = { examYear: 2027, school: '', major: '', subjects: ['数学一', '英语一', '考研政治'], dailyMinutes: 120, foundation: '', goal: '', examDate: '' };
const field = 'mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-60';
function message(err: unknown) { return axios.isAxiosError(err) ? err.response?.data?.error?.message || '请求失败，请稍后重试。' : '请求失败，请稍后重试。'; }

export default function StudyPlanner({ onShowMistakes }: { onShowMistakes?: () => void }) {
    const [profile, setProfile] = useState<Profile>(initial);
    const [profileSaved, setProfileSaved] = useState(false);
    const [plans, setPlans] = useState<Summary[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [plan, setPlan] = useState<Plan | null>(null);
    const [selectedDate, setSelectedDate] = useState('');
    const dayTabsId = useId();
    const [startDate, setStartDate] = useState(today);
    const [requirements, setRequirements] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [dirty, setDirty] = useState(false);
    const [mock, setMock] = useState(false);
    const [planView, setPlanView] = useState<'week' | 'profile'>('week');
    const profilePanel = useRef<HTMLDetailsElement | null>(null);
    const generationPanel = useRef<HTMLDetailsElement | null>(null);
    const lock = useRef(false);
    const saveId = useRef(crypto.randomUUID());
    const mounted = useRef(false);
    useEffect(() => {
        const sync = (event: Event) => {
            const { planId, taskId, completed } = (event as CustomEvent<{ planId: string; taskId: string; completed: boolean }>).detail;
            setPlan((previous) => previous?.id === planId ? { ...previous, tasks: previous.tasks.map((task) => task.id === taskId ? { ...task, completed } : task) } : previous);
            void axios.get<{ plans: Summary[]; hasMore: boolean }>('/api/plans').then(({ data }) => {
                if (mounted.current) { setPlans(data.plans); setHasMore(data.hasMore); }
            }).catch(() => { if (mounted.current) setError('打卡已保存，计划列表更新失败，请刷新页面。'); });
        };
        window.addEventListener('study-task-updated', sync);
        return () => window.removeEventListener('study-task-updated', sync);
    }, []);
    async function list(offset = 0) {
        const { data } = await axios.get<{ plans: Summary[]; hasMore: boolean }>('/api/plans', { params: { offset } });
        if (!mounted.current) return;
        setPlans((old) => offset ? [...old, ...data.plans] : data.plans); setHasMore(data.hasMore);
    }
    useEffect(() => {
        mounted.current = true;
        const abort = new AbortController();
        void Promise.all([axios.get<{ profile: Profile | null }>('/api/profile', { signal: abort.signal }), axios.get<{ plans: Summary[]; hasMore: boolean }>('/api/plans', { signal: abort.signal })])
            .then(async ([p, list]) => {
                if (abort.signal.aborted) return;
                if (p.data.profile) { setProfile(p.data.profile); setProfileSaved(true); }
                setPlans(list.data.plans); setHasMore(list.data.hasMore);
                if (list.data.plans[0]) {
                    const { data } = await axios.get<{ plan: Plan }>(`/api/plans/${list.data.plans[0].id}`, { signal: abort.signal });
                    if (!abort.signal.aborted) setPlan(data.plan);
                }
            }).catch((err: unknown) => { if (!abort.signal.aborted) setError(message(err)); })
            .finally(() => { if (!abort.signal.aborted) setLoading(false); });
        return () => { mounted.current = false; abort.abort(); };
    }, []);
    async function act(task: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true; setBusy(true); setError(''); setNotice('');
        try { await task(); } catch (err) { if (mounted.current) setError(message(err)); }
        finally { lock.current = false; if (mounted.current) setBusy(false); window.dispatchEvent(new Event('model-usage-changed')); }
    }
    async function saveProfile(event: FormEvent) {
        event.preventDefault();
        await act(async () => {
            const { data } = await axios.put<{ profile: Profile }>('/api/profile', { ...profile, subjects: Array.from(new Set(profile.subjects.map((subject) => subject.trim()).filter(Boolean))) });
            if (mounted.current) { setProfile(data.profile); setProfileSaved(true); setNotice('备考档案已保存，生成计划将使用已保存的档案。'); }
        });
    }
    function replace(next: Plan) { setPlan(next); setDirty(true); }
    function editTask(id: string, update: Partial<Task>) { if (plan) replace({ ...plan, tasks: plan.tasks.map((task) => task.id === id ? { ...task, ...update } : task) }); }
    const days = plan ? Array.from({ length: 7 }, (_, i) => new Date(Date.parse(plan.startDate + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10)) : [];
    const activeDate = days.includes(selectedDate) ? selectedDate : days.includes(today()) ? today() : days[0];
    const activeDayIndex = days.indexOf(activeDate || '');
    const overBudgetDays = plan ? days.filter((date) => plan.tasks.filter((task) => task.date === date).reduce((sum, task) => sum + task.minutes, 0) > plan.dailyMinutes) : [];
    const dayTasks = plan?.tasks.filter((task) => task.date === activeDate) || [];
    const dayCompleted = dayTasks.filter((task) => task.completed).length;
    const dayPercent = dayTasks.length ? Math.round(dayCompleted / dayTasks.length * 100) : 0;
    const activeMinutes = dayTasks.reduce((sum, task) => sum + task.minutes, 0);
    const sortedPlans = [...plans].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const planIndex = sortedPlans.findIndex((item) => item.id === plan?.id);
    const previousPlan = planIndex > 0 ? sortedPlans[planIndex - 1] : undefined;
    const nextPlan = planIndex >= 0 ? sortedPlans[planIndex + 1] : undefined;
    const currentWeek = sortedPlans.find((item) => item.startDate <= today() && Date.parse(item.startDate + 'T00:00:00Z') + 7 * 86400000 > Date.parse(today() + 'T00:00:00Z'));
    function openPlan(id: string) {
        if (dirty && !window.confirm('有未保存的修改，确认放弃并切换？')) return;
        void act(async () => { const { data } = await axios.get<{ plan: Plan }>(`/api/plans/${id}`); if (mounted.current) { setPlan(data.plan); setSelectedDate(''); setDirty(false); setMock(false); } });
    }
    function showProfile() { setPlanView('profile'); if (profilePanel.current) profilePanel.current.open = true; }
    function showGeneration() { setPlanView('week'); window.requestAnimationFrame(() => { if (generationPanel.current) { generationPanel.current.open = true; generationPanel.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }); }
    if (loading) return <LoadingSkeleton label="正在加载档案和计划…" />;
    return <div className="work-page planning-page flex flex-col gap-5">
        <header className="order-0 flex flex-wrap items-center justify-between gap-3"><div><h1>档案与复习计划</h1><p className="mt-2 text-sm text-muted-foreground">让目标落到每一天，也为自己留一点余地。</p></div><div className="flex gap-2"><button disabled={busy} onClick={showProfile} className="rounded-lg border bg-white px-4 py-2.5 text-sm text-slate-600">调整档案</button><button disabled={busy} onClick={showGeneration} className="rounded-lg bg-primary px-4 py-2.5 text-sm text-white">生成学习计划</button></div></header>
        <div role="tablist" aria-label="计划工作区" className="planning-view-tabs order-1"><button role="tab" id={`${dayTabsId}-week`} aria-controls={`${dayTabsId}-week-content`} aria-selected={planView === 'week'} onClick={() => setPlanView('week')}>本周计划</button><button role="tab" id={`${dayTabsId}-profile`} aria-controls={`${dayTabsId}-profile-content`} aria-selected={planView === 'profile'} onClick={showProfile}>备考档案</button></div>
        <div className="plan-profile-summary order-2" aria-label="备考目标摘要">{[['目标院校', profileSaved ? profile.school : '待设置'], ['报考专业', profileSaved ? profile.major : '待设置'], ['每日时间', `${profile.dailyMinutes} 分钟`], ['当前基础', profileSaved ? profile.foundation : '待设置']].map(([label, value]) => <div key={label}><p>{label}</p><strong title={value}>{value}</strong></div>)}</div>
        {error && <p role="alert" className="order-3 rounded bg-red-50 p-3 text-red-700">{error}</p>}
        {notice && <p role="status" className="order-3 rounded bg-green-50 p-3 text-green-700">{notice}</p>}
        <details ref={profilePanel} id={`${dayTabsId}-profile-content`} aria-labelledby={`${dayTabsId}-profile`} open={!profileSaved} className={`order-3 rounded-2xl border bg-white ${planView === 'profile' ? '' : 'hidden'}`}>
        <summary className="flex list-none items-center gap-3 p-5 text-sm font-medium"><SlidersHorizontal className="size-4 text-primary" aria-hidden="true" /><span>备考档案</span><span className="ml-auto min-w-0 truncate text-xs font-normal text-muted-foreground">{profileSaved ? `${profile.examYear} · ${profile.school}` : '先设置目标与学习节奏'}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /></summary>
        <form onSubmit={(e) => void saveProfile(e)} className="space-y-5 border-t p-4 sm:p-5">
            <fieldset disabled={busy} className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 sm:p-6">
                <legend className="sr-only">目标信息</legend>
                <h3 className="font-semibold sm:col-span-2">目标信息</h3>
                <label>考试年份<CompactSelect className={field} value={profile.examYear} onChange={(e) => setProfile({ ...profile, examYear: Number(e.target.value) })}>{Array.from({ length: 75 }, (_, i) => 2026 + i).map((year) => <option key={year} value={year}>{year} 年</option>)}</CompactSelect></label>
                <label>目标院校<input className={field} required maxLength={100} value={profile.school} onChange={(e) => setProfile({ ...profile, school: e.target.value })} /></label>
                <label>目标专业<input className={field} required maxLength={100} value={profile.major} onChange={(e) => setProfile({ ...profile, major: e.target.value })} /></label>
            </fieldset>
            <fieldset disabled={busy} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <legend className="sr-only">报考科目</legend>
                <h3 className="mb-5 font-semibold">报考科目</h3>
                <SubjectFields subjects={profile.subjects} onChange={(subjects) => setProfile({ ...profile, subjects })} />
            </fieldset>
            <fieldset disabled={busy} className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 sm:p-6">
                <legend className="sr-only">学习节奏</legend>
                <h3 className="font-semibold sm:col-span-2">学习节奏</h3>
                <label>每天能学多久<DurationSelect value={profile.dailyMinutes} minimum={15} step={15} onChange={(dailyMinutes) => setProfile({ ...profile, dailyMinutes })} /></label>
                <label>考试日期（可选，请自行核对）<input className={field} type="date" value={profile.examDate} onChange={(e) => setProfile({ ...profile, examDate: e.target.value })} /></label>
                <label>当前基础<textarea className={field} required maxLength={500} value={profile.foundation} onChange={(e) => setProfile({ ...profile, foundation: e.target.value })} /></label>
                <label>学习目标<textarea className={field} required maxLength={500} value={profile.goal} onChange={(e) => setProfile({ ...profile, goal: e.target.value })} /></label>
            </fieldset>
            <button disabled={busy} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">保存档案</button>
        </form>
        </details>
        <details ref={generationPanel} className={`order-6 rounded-xl border bg-white p-4 space-y-3 ${planView === 'week' ? '' : 'hidden'}`}>
            <summary className="cursor-pointer font-semibold">生成一周计划</summary>
            <p className="text-sm text-slate-500">先保存档案。AI 草稿需要你确认后保存，重新生成不会覆盖已保存计划。</p>
            <label className="block">起始日期<input className={field} type="date" value={startDate} disabled={busy} onChange={(e) => setStartDate(e.target.value)} /></label>
            <label className="block">补充要求<textarea className={field} maxLength={1000} value={requirements} disabled={busy} onChange={(e) => setRequirements(e.target.value)} placeholder="例如：英语基础薄弱，数学优先复习极限" /></label>
            <button disabled={busy || !startDate} className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50" onClick={() => {
                if (dirty && !window.confirm('当前有未保存的计划修改，确认放弃并重新生成？')) return;
                void act(async () => {
                    const { data } = await axios.post<{ draft: Plan; mock: boolean }>('/api/plans/generate', { startDate, requirements });
                    if (mounted.current) { setPlan(data.draft); setSelectedDate(''); setMock(data.mock); setDirty(true); saveId.current = crypto.randomUUID(); setNotice('草稿已生成，请检查后确认保存。'); }
                });
            }}>{busy ? '处理中…' : '生成七天计划'}</button>
        </details>
        <details open={!plan} className={`order-5 rounded-xl border bg-white p-4 space-y-3 ${planView === 'week' ? '' : 'hidden'}`}>
            <summary className="cursor-pointer font-semibold">已保存计划</summary>
            {!plans.length && <p className="text-sm text-slate-500">尚无计划</p>}
            <div className="flex flex-wrap gap-2">{plans.map((item) => <button key={item.id} disabled={busy} className="rounded border px-3 py-2 text-left text-sm" onClick={() => {
                if (dirty && !window.confirm('有未保存的修改，确认放弃并切换？')) return;
                void act(async () => { const { data } = await axios.get<{ plan: Plan }>(`/api/plans/${item.id}`); if (mounted.current) { setPlan(data.plan); setSelectedDate(''); setDirty(false); setMock(false); } });
            }}>{item.title} · {item.startDate} · {item.completed}/{item.total}</button>)}</div>
            {hasMore && <button disabled={busy} onClick={() => void act(async () => { await list(plans.length); })} className="text-blue-600">加载更多</button>}
        </details>
        {!plan && planView === 'week' && <section className="order-4 rounded-xl border border-dashed bg-white p-8 text-center"><h3>还没有学习计划</h3><p className="mt-2 text-sm text-slate-500">先完善备考档案，再生成适合自己的七天计划。</p><button className="mt-4 text-sm text-primary" onClick={profileSaved ? showGeneration : showProfile}>{profileSaved ? '生成学习计划' : '完善备考档案'}</button></section>}
        {plan && <section id={`${dayTabsId}-week-content`} aria-labelledby={`${dayTabsId}-week`} className={`plan-week order-4 space-y-4 ${planView === 'week' ? '' : 'hidden'}`}>
            <div className="plan-calendar space-y-4 rounded-xl border bg-white p-4 sm:p-5">
            <h3 className="sr-only">{plan.id ? '计划详情' : '待确认草稿'}{dirty ? '（未保存修改）' : ''}</h3>
            {mock && <p className="text-amber-700">模拟计划，仅用于流程测试，没有调用云端模型。</p>}
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="plan-calendar-title"><button aria-label="上一份七天计划" title={previousPlan ? previousPlan.title : '没有更早的已加载计划'} disabled={busy || !previousPlan} onClick={() => previousPlan && openPlan(previousPlan.id)} className="disabled:opacity-40"><ChevronLeft className="size-4" /></button><h2>{Number(days[0]?.slice(5,7))}月{Number(days[0]?.slice(8))}日 — {Number(days[6]?.slice(5,7))}月{Number(days[6]?.slice(8))}日</h2><button aria-label="下一份七天计划" title={nextPlan ? nextPlan.title : '没有更晚的已加载计划'} disabled={busy || !nextPlan} onClick={() => nextPlan && openPlan(nextPlan.id)} className="disabled:opacity-40"><ChevronRight className="size-4" /></button></div><div className="flex flex-wrap items-center gap-3"><button disabled={busy || (!currentWeek && !days.includes(today()))} className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40" title={currentWeek || days.includes(today()) ? '显示包含今天的已保存计划' : '尚无包含今天的已加载计划'} onClick={() => { if (days.includes(today())) setSelectedDate(today()); else if (currentWeek) openPlan(currentWeek.id); }}>回到本周</button><p className="border-l pl-3 text-sm text-slate-500">本周已完成 <strong className="text-primary">{plan.tasks.filter((task) => task.completed).length}</strong> / {plan.tasks.length} 项</p></div></div>
            <div role="tablist" aria-label="七天计划日期" className="flex gap-2 overflow-x-auto pb-2 lg:grid lg:grid-cols-7" onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || busy) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? 6 : (activeDayIndex + (event.key === 'ArrowRight' ? 1 : 6)) % 7;
                setSelectedDate(days[next]!);
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
            }}>
                {days.map((date, index) => {
                    const tasks = plan.tasks.filter((task) => task.date === date);
                    const done = tasks.filter((task) => task.completed).length;
                    const minutes = tasks.reduce((sum, task) => sum + task.minutes, 0);
                    const active = date === activeDate;
                    const weekDay = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(date + 'T00:00:00Z').getUTCDay()];
                    return <button key={date} type="button" role="tab" id={`${dayTabsId}-tab-${index}`} aria-controls={`${dayTabsId}-panel`} aria-selected={active} tabIndex={active ? 0 : -1} disabled={busy} title={`${date} · ${minutes}/${plan.dailyMinutes} 分钟 · 完成 ${done}/${tasks.length} 项`} onClick={() => setSelectedDate(date)} className={`plan-date min-w-20 shrink-0 rounded-xl border p-2 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-400 lg:min-w-0 ${active ? 'border-blue-200 bg-blue-100' : 'border-slate-200 bg-white hover:border-blue-200'}`}>
                        <span className={`block text-xs ${active ? 'text-blue-600' : 'text-slate-500'}`}>{weekDay}</span>
                        <span className="mt-1 block text-lg font-semibold">{Number(date.slice(8))}{date === today() && <small className="ml-1 text-xs font-normal">今天</small>}</span>
                        <span className="sr-only">{minutes} 分钟 · 完成 {done}/{tasks.length} 项</span>
                    </button>;
                })}
            </div>
            <p className="sr-only">点击日期切换当天任务，切换不会丢失编辑；全部七天修改一起保存。</p>
            </div>
            {overBudgetDays.length > 0 && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">以下日期超出每日时间预算，请调整后保存：{overBudgetDays.join('、')}</p>}
            <div className="plan-day-layout">
            {days.filter((date) => date === activeDate).map((date) => {
                const tasks = plan.tasks.filter((task) => task.date === date);
                const minutes = tasks.reduce((sum, task) => sum + task.minutes, 0);
                return <div key={date} role="tabpanel" id={`${dayTabsId}-panel`} aria-labelledby={`${dayTabsId}-tab-${activeDayIndex}`} className="plan-tasks rounded-2xl border border-slate-200 bg-slate-50/50 p-3 sm:p-5">
                    <div className="plan-day-heading"><h4>{date === today() ? '今日安排' : `${Number(date.slice(5,7))}月${Number(date.slice(8))}日安排`}</h4><p className={minutes > plan.dailyMinutes ? 'text-red-600' : ''}>{tasks.length} 项任务 · {minutes} 分钟</p><div className="ml-auto flex gap-2 text-xs"><button disabled={busy || activeDayIndex === 0} className="text-blue-600 disabled:text-slate-300" onClick={() => setSelectedDate(days[activeDayIndex - 1]!)}>← 前一天</button><button disabled={busy || activeDayIndex === 6} className="text-blue-600 disabled:text-slate-300" onClick={() => setSelectedDate(days[activeDayIndex + 1]!)}>后一天 →</button></div></div>
                    {!tasks.length && <p className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-500">当天还没有任务，可以点击下方按钮添加。</p>}
                    {tasks.map((task, index) => <fieldset key={task.id} disabled={busy} className="plan-task min-w-0 rounded-xl border bg-white p-4">
                        <div className="flex items-start justify-between gap-3 pr-6"><label className="flex min-w-0 items-start gap-3"><input type="checkbox" aria-label={`完成任务：${task.topic}`} className="mt-1 size-4 shrink-0" checked={task.completed} onChange={(e) => editTask(task.id, { completed: e.target.checked })} /><span className="task-title break-words font-semibold">{task.topic}</span></label><span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500"><Clock3 className="size-3.5" />{task.minutes} 分钟</span></div>
                        <p className="task-description pl-8 text-slate-600"><span className="mr-2 rounded bg-accent px-1.5 py-0.5 text-xs text-primary">{task.subject}</span>{task.content}</p>
                        <details className="plan-task-editor pl-7"><summary aria-label={`编辑任务 ${index + 1}${task.completed ? ' · 已完成' : ' · 待完成'}`} title="编辑任务" className="plan-task-edit-toggle cursor-pointer list-none text-slate-500"><Pencil className="size-3.5" aria-hidden="true" /></summary><div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                        <button type="button" onClick={() => replace({ ...plan, tasks: plan.tasks.filter((item) => item.id !== task.id) })} className="text-right text-sm text-red-600 sm:col-span-2">删除任务</button>
                        <label>科目<TaskSubjectSelect value={task.subject} subjects={profile.subjects} onChange={(subject) => editTask(task.id, { subject })} /></label>
                        <label>学习时长<DurationSelect value={task.minutes} onChange={(minutes) => editTask(task.id, { minutes })} /></label>
                        <label>主题<input className={field} value={task.topic} maxLength={120} onChange={(e) => editTask(task.id, { topic: e.target.value })} /></label>
                        <label>任务内容<textarea className={field} value={task.content} maxLength={500} onChange={(e) => editTask(task.id, { content: e.target.value })} /></label>
                        </div></details>
                    </fieldset>)}
                    <button disabled={busy || plan.tasks.length >= 70} className="text-sm text-blue-600" onClick={() => replace({ ...plan, tasks: [...plan.tasks, { id: crypto.randomUUID(), date, subject: profile.subjects[0] || '综合备考', topic: '复习任务', content: '请填写具体任务', minutes: 15, completed: false }] })}>＋ 添加任务</button>
                </div>;
            })}
            <aside className="space-y-4"><section className="rounded-xl border bg-white p-5"><h3>{activeDate === today() ? '今日进度' : '当日进度'}</h3><div className="mt-5 flex flex-wrap items-center gap-5"><div role="progressbar" aria-label="所选日期任务完成率" aria-valuenow={dayPercent} aria-valuemin={0} aria-valuemax={100} className="plan-progress-ring" style={{ background: `conic-gradient(var(--primary) ${dayPercent}%, #EEF1F7 0)` }}><span>{dayPercent}%</span></div><div className="plan-progress-totals"><p className="text-sm text-slate-500">已完成</p><p className="mt-2 text-lg"><strong className="text-primary">{dayCompleted}</strong> / {dayTasks.length} 项</p></div></div>
                    <div className="plan-time-budget"><div className="plan-time-head"><span>时间预算</span><b>{activeMinutes} / {plan.dailyMinutes} 分钟</b></div><div className="plan-time-bar"><span style={{ width: `${Math.min(100, Math.round(activeMinutes / Math.max(plan.dailyMinutes, 1) * 100))}%` }} /></div></div>
                    {dirty && <p className="mt-4 text-xs text-amber-700">当前进度含未保存修改，请点击下方保存。</p>}</section><section className="rounded-xl border bg-white p-5"><h3>复习建议</h3><p className="mt-3 text-sm leading-7 text-slate-600">{dayTasks.length ? dayCompleted === dayTasks.length ? '当日任务已完成，可以回看易错知识点，为下一天留一点余地。' : `还有 ${dayTasks.length - dayCompleted} 项任务，按自己的节奏逐项完成。` : '当天还没有任务，可以按自己的学习节奏补充安排。'}</p>{onShowMistakes && <button onClick={onShowMistakes} className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-primary">查看错题本<ArrowUpRight className="size-4" aria-hidden="true" /></button>}</section></aside>
            </div>
            <details className="rounded-xl border bg-white px-4 py-3"><summary className="w-fit cursor-pointer text-xs text-slate-500">编辑计划名称 · {plan.title}</summary><label className="mt-2 block text-sm">计划标题<input className={field} value={plan.title} maxLength={80} disabled={busy} onChange={(e) => replace({ ...plan, title: e.target.value })} /></label></details>
            <div className="flex flex-wrap gap-4"><button disabled={busy || !dirty} className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50" onClick={() => void act(async () => {
                const { data } = plan.id ? await axios.put<{ plan: Plan }>(`/api/plans/${plan.id}`, plan) : await axios.post<{ plan: Plan }>('/api/plans', { plan, requestId: saveId.current });
                if (mounted.current) { setPlan(data.plan); setDirty(false); setNotice('计划与任务完成状态已保存。'); await list(); }
            })}>{plan.id ? '保存修改与打卡' : '确认保存计划'}</button>
            {plan.id && <button disabled={busy} className="text-red-600" onClick={() => { if (window.confirm('确认删除整个计划？此操作无法恢复。')) void act(async () => { await axios.delete(`/api/plans/${plan.id}`); if (mounted.current) { setPlan(null); setDirty(false); await list(); } }); }}>删除整个计划</button>}</div>
            <p className="text-xs text-slate-500">勾选、添加、编辑和删除任务后，请点击保存。离开此页面前请先保存修改。</p>
        </section>}
    </div>;
}


