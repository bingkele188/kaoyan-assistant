import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { CompactSelect } from '../ui/compact-select';
import { MathMarkdown } from '../ui/math-markdown';
import { LoadingSkeleton } from '../ui/loading-skeleton';
import { AlertDialog } from 'radix-ui';
import { Trash2, X, Search, Pencil, Check, RotateCcw, NotebookPen, Plus, SlidersHorizontal } from 'lucide-react';

type Entry = { id?: string; title: string; subject: string; question: string; answer: string; notes: string; status: string; reviewCount?: number; lastReviewedAt?: number | null; createdAt?: number; sourceImageUrl?: string };
type Listing = { mistakes: Entry[]; subjects: string[]; hasMore: boolean; stats?: { total: number; pending: number; mastered: number } };
const empty = (): Entry => ({ title: '', subject: '考研数学', question: '', answer: '', notes: '', status: '未掌握' });
const field = 'mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-blue-100';
const errorText = (err: unknown) => axios.isAxiosError(err) ? err.response?.data?.error?.message || '请求失败，请重试。' : '请求失败，请重试。';

export default function MistakeNotebook({ active = true }: { active?: boolean }) {
    const [data, setData] = useState<Listing>({ mistakes: [], subjects: [], hasMore: false });
    const [subject, setSubject] = useState('');
    const [status, setStatus] = useState('');
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState(false);
    const [editor, setEditor] = useState<Entry | null>(null);
    const [dirty, setDirtyState] = useState(false);
    const dirtyRef = useRef(false);
    function setDirty(value: boolean) { dirtyRef.current = value; setDirtyState(value); }
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [batchMode, setBatchMode] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const lock = useRef(false);
    const requestId = useRef(crypto.randomUUID());
    const batchButton = useRef<HTMLButtonElement | null>(null);
    const deleteButton = useRef<HTMLButtonElement | null>(null);
    useEffect(() => {
        if (!active) return;
        const abort = new AbortController();
        const timer = window.setTimeout(() => { setLoading(true); void axios.get<Listing>('/api/mistakes', { params: { subject, status, q: query }, signal: abort.signal }).then(({ data }) => { if (!abort.signal.aborted) { setData(data); setError(''); setSelected((old) => old.filter((id) => data.mistakes.some((entry) => entry.id === id))); setEditor((old) => dirtyRef.current || (old && !old.id) ? old : data.mistakes.find((item) => item.id === old?.id) || data.mistakes[0] || null); } })
            .catch((err: unknown) => { if (!abort.signal.aborted) setError(errorText(err)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
        }, 180);
        return () => { window.clearTimeout(timer); abort.abort(); };
    }, [active, subject, status, query]);
    function chooseSubject(value: string) {
        if (value === subject) return;
        setSubject(value); setSelected([]); setLoading(true);
    }
    async function reload(offset = 0) {
        const result = await axios.get<Listing>('/api/mistakes', { params: { subject, status, q: query, offset } });
        setData((old) => offset ? { ...result.data, mistakes: [...old.mistakes, ...result.data.mistakes] } : result.data);
        if (!offset) {
            setSelected((old) => old.filter((id) => result.data.mistakes.some((entry) => entry.id === id)));
            setEditor((old) => dirtyRef.current || (old && !old.id) ? old : result.data.mistakes.find((entry) => entry.id === old?.id) || result.data.mistakes[0] || null);
        }
    }
    async function act(task: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true; setBusy(true); setError(''); setNotice('');
        try { await task(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); lock.current = false; }
    }
    function canLeave() { return !dirty || window.confirm('有未保存的错题修改，确认放弃？'); }
    function edit(update: Partial<Entry>) { if (editor) { setEditor({ ...editor, ...update }); setDirty(true); } }
    const stats = data.stats;
    const statTotal = stats?.total ?? 0;
    const statPending = stats?.pending ?? 0;
    const statMastered = stats?.mastered ?? 0;
    const statReviewing = Math.max(0, statTotal - statPending - statMastered);
    const visibleIds = data.mistakes.flatMap((entry) => entry.id ? [entry.id] : []);
    const selectableIds = visibleIds.slice(0, 100);
    const selectedIds = selected.filter((id) => visibleIds.includes(id));
    const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));
    function selectEntry(id: string, checked: boolean) {
        setSelected((old) => checked ? old.includes(id) || old.length >= 100 ? old : [...old, id] : old.filter((value) => value !== id));
    }
    async function deleteSelected() {
        if (!selectedIds.length) return;
        const ids = [...selectedIds];
        await act(async () => {
            const response = await axios.post<{ deleted: number }>('/api/mistakes/bulk-delete', { ids });
            setData((old) => ({ ...old, mistakes: old.mistakes.filter((entry) => !entry.id || !ids.includes(entry.id)) }));
            if (editor?.id && ids.includes(editor.id)) { setEditor(null); setDirty(false); }
            setSelected([]); setBatchMode(false); setDeleteOpen(false);
            setNotice(`已删除 ${response.data.deleted} 道错题。`);
            try { await reload(); }
            catch (err) { setError(`删除已完成，但列表刷新失败：${errorText(err)} 请点击刷新列表。`); }
        });
    }
    return <div className="work-page notebook-page space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 id="mistakes-heading" tabIndex={-1}>错题本</h1><p className="mt-2 text-sm text-slate-500">把每一次出错，变成下一次进步。</p></div><div className="flex flex-wrap gap-2"><button ref={batchButton} disabled={busy || loading || !visibleIds.length} aria-pressed={batchMode} onClick={() => { setBatchMode(!batchMode); setSelected([]); }} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50 ${batchMode ? 'border-primary bg-accent text-primary' : 'bg-white text-slate-600 hover:border-slate-300'}`}><Trash2 className="size-4" aria-hidden="true" />批量删除</button><button disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white" onClick={() => { if (canLeave()) { setEditor(empty()); setEditing(true); setDirty(false); setBatchMode(false); setSelected([]); requestId.current = crypto.randomUUID(); } }}><Plus className="size-5" aria-hidden="true" />添加错题</button></div></header>
        {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-700">{notice}</p>}
        <div className="notebook-summary">
            <div className="notebook-stats" aria-label="错题统计">{[['全部错题', data.stats?.total], ['待复习', data.stats?.pending], ['已掌握', data.stats?.mastered]].map(([label, value]) => <div key={String(label)}><p>{label}</p><strong>{value ?? '—'}</strong></div>)}</div>
            {statTotal > 0 && <section className="notebook-mastery" aria-label="错题掌握进度"><div className="notebook-mastery-head"><h3>掌握进度</h3><span><b>{statMastered}</b> / {statTotal} 已掌握</span></div><div className="notebook-mastery-bar"><span className="s1" style={{ width: `${statMastered / statTotal * 100}%` }} /><span className="s2" style={{ width: `${statReviewing / statTotal * 100}%` }} /><span className="s3" style={{ width: `${statPending / statTotal * 100}%` }} /></div><div className="notebook-mastery-legend"><span><i />已掌握 {statMastered}</span><span><i />复习中 {statReviewing}</span><span><i />待复习 {statPending}</span></div></section>}
        </div>
        <div className="notebook-toolbar">
            <label className="notebook-search"><span className="sr-only">搜索错题</span><Search className="absolute left-3 top-3 size-5 text-slate-400" aria-hidden="true" /><input aria-label="搜索错题" type="search" maxLength={160} value={query} disabled={busy} onChange={(e) => { setQuery(e.target.value); setSelected([]); setLoading(true); }} placeholder="搜索题目、知识点或笔记…" className={field} /></label>
            <div className="notebook-subjects" role="group" aria-label="错题学科">{['', ...data.subjects].map((value) => <button key={value} disabled={busy} aria-pressed={subject === value} onClick={() => chooseSubject(value)}>{value === '' ? '全部学科' : ({ 考研数学: '数学', 考研英语: '英语', 考研政治: '政治', 计算机408: '计算机' } as Record<string, string>)[value] || value}</button>)}</div>
            <label className="notebook-status"><span className="sr-only">掌握状态</span><CompactSelect ariaLabel="筛选掌握状态" className={field} disabled={busy} value={status} onChange={(e) => { setStatus(e.target.value); setSelected([]); setLoading(true); }}><option value="">掌握状态：全部</option>{['未掌握', '复习中', '已掌握'].map((value) => <option key={value} value={value}>{value === '未掌握' ? '待复习' : value}</option>)}</CompactSelect></label>
            <details className="notebook-extra"><summary aria-label="更多错题筛选" title="更多筛选与刷新"><SlidersHorizontal className="size-4" aria-hidden="true" /></summary><div><label className="block text-sm">科目<CompactSelect ariaLabel="筛选错题科目" className={field} disabled={busy} value={subject} onChange={(e) => chooseSubject(e.target.value)}><option value="">全部科目</option>{data.subjects.map((value) => <option key={value}>{value}</option>)}</CompactSelect></label><button disabled={busy} onClick={() => void act(async () => { await reload(); })} className="mt-3 text-sm text-blue-600">刷新列表</button></div></details>
        </div>
        {batchMode && <div role="region" aria-label="批量管理错题" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-accent p-4"><div className="space-y-1"><label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" aria-label="全选当前已加载错题" disabled={busy || loading || !selectableIds.length} checked={allSelected} ref={(node) => { if (node) node.indeterminate = selectedIds.length > 0 && !allSelected; }} onChange={() => setSelected(allSelected ? [] : selectableIds)} className="size-4" />全选当前已加载</label><p className="text-xs text-muted-foreground">已选 {selectedIds.length} 道 · 已加载 {visibleIds.length} 道，每次最多删除 100 道。</p></div><div className="flex flex-wrap gap-2"><button ref={deleteButton} disabled={busy || loading || !selectedIds.length} onClick={() => { setError(''); setDeleteOpen(true); }} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"><Trash2 className="size-4" aria-hidden="true" />删除所选（{selectedIds.length}）</button><button disabled={busy} onClick={() => { setBatchMode(false); setSelected([]); }} className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-2 text-sm text-slate-600"><X className="size-3.5" aria-hidden="true" />取消</button></div></div>}
        <div className="notebook-columns grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.45fr)]">
            <aside className="notebook-list min-w-0 space-y-2">{loading ? <LoadingSkeleton label="正在加载错题…" cards={1} /> : !data.mistakes.length ? <p className="rounded-xl border bg-white p-4 text-sm text-slate-500">暂无符合条件的错题，可手动录入或从 AI 答疑收藏。</p> : data.mistakes.map((item) => batchMode ? <label key={item.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${item.id && selectedIds.includes(item.id) ? 'border-blue-300 bg-blue-50' : 'bg-white'}`}><input type="checkbox" aria-label={`选择错题：${item.title}`} disabled={busy || !item.id || (selectedIds.length >= 100 && !selectedIds.includes(item.id))} checked={Boolean(item.id && selectedIds.includes(item.id))} onChange={(event) => selectEntry(item.id!, event.target.checked)} className="mt-1 size-4 shrink-0" /><span className="min-w-0"><span className="block truncate font-medium">{item.title}</span><span className="mt-2 block text-xs text-slate-500">{item.subject} · {item.status} · 复习 {item.reviewCount || 0} 次</span></span></label> : <button key={item.id} disabled={busy} aria-current={item.id === editor?.id ? 'true' : undefined} className={`notebook-item w-full rounded-xl border p-4 text-left ${item.id === editor?.id ? 'is-selected' : 'bg-white'}`} onClick={() => { if (canLeave()) { setEditor(item); setEditing(false); setDirty(false); } }}><div className="flex items-start justify-between gap-2"><p className="min-w-0 font-semibold">{item.title}</p><span className={`mastery-badge ${item.status === '已掌握' ? 'is-mastered' : ''}`}>{item.status === '未掌握' ? '待复习' : item.status}</span></div><p className="mt-1 text-xs text-slate-500">{item.subject}</p><div className="notebook-excerpt mt-2 max-h-12 overflow-hidden text-sm text-slate-600"><MathMarkdown text={item.question} /></div><p className="mt-2 text-xs text-slate-500">{item.createdAt ? new Date(item.createdAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai' }) + ' · ' : ''}已复习 {item.reviewCount || 0} 次</p></button>)}
                {data.hasMore && <button disabled={busy} className="p-3 text-sm text-blue-600" onClick={() => void act(async () => { await reload(data.mistakes.length); })}>加载更多</button>}
            </aside>
            {editor?.id && !editing ? <MistakeReading entry={editor} busy={busy} onEdit={() => setEditing(true)} onMaster={() => void act(async () => { const { data } = await axios.put<{ mistake: Entry }>(`/api/mistakes/${editor.id}`, { ...editor, status: '已掌握' }); setEditor(data.mistake); setNotice('已标记为已掌握。'); await reload(); })} onReview={() => void act(async () => { const { data } = await axios.post<{ mistake: Entry }>(`/api/mistakes/${editor.id}/review`, {}); setEditor(data.mistake); setNotice('已记录一次复习，掌握状态可单独修改。'); await reload(); })} onDelete={() => { if (window.confirm('确认删除这道错题？无法恢复。')) void act(async () => { await axios.delete(`/api/mistakes/${editor.id}`); setEditor(null); await reload(); }); }} /> : editor ? <form className="min-w-0 space-y-4 rounded-2xl border bg-white p-5" onSubmit={(event) => { event.preventDefault(); void act(async () => {
                const response = editor.id ? await axios.put<{ mistake: Entry }>(`/api/mistakes/${editor.id}`, editor) : await axios.post<{ mistake: Entry }>('/api/mistakes', { mistake: editor, requestId: requestId.current });
                setEditor(response.data.mistake); setEditing(false); setDirty(false); setNotice('错题已保存。'); await reload();
            }); }}>
                <h3 className="font-semibold">{editor.id ? '错题详情' : '录入错题'}{dirty ? '（未保存）' : ''}</h3>
                <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <label>标题<input required maxLength={120} className={field} value={editor.title} onChange={(e) => edit({ title: e.target.value })} /></label>
                    <label>科目<input required maxLength={80} className={field} value={editor.subject} onChange={(e) => edit({ subject: e.target.value })} placeholder="如数学一、英语二、408" /></label>
                    <div className="sm:col-span-2"><h4 className="font-medium">题目与前文条件</h4>{editor.sourceImageUrl && <img src={editor.sourceImageUrl} alt="收藏题目的原始图片" className="my-3 max-h-72 max-w-full rounded-lg border object-contain" loading="lazy" />}<MathMarkdown text={editor.question || '请填写题目'} /><details open={!editor.id}><summary className="mt-2 cursor-pointer text-sm text-blue-600">编辑题目源码（Markdown / LaTeX）</summary><textarea aria-label="题目源码" rows={4} maxLength={20000} className={field} value={editor.question} onChange={(e) => edit({ question: e.target.value })} /></details></div>
                    <div className="sm:col-span-2"><h4 className="font-medium">参考解析</h4><MathMarkdown text={editor.answer || '暂无解析'} /><details open={!editor.id}><summary className="mt-2 cursor-pointer text-sm text-blue-600">编辑解析源码（Markdown / LaTeX）</summary><textarea aria-label="解析源码" rows={5} maxLength={60000} className={field} value={editor.answer} onChange={(e) => edit({ answer: e.target.value })} /></details></div>
                    <label className="sm:col-span-2">易错点与个人笔记<textarea aria-label="易错点与个人笔记" rows={3} maxLength={5000} className={field} value={editor.notes} onChange={(e) => edit({ notes: e.target.value })} /></label>
                    <label>掌握状态<CompactSelect className={field} value={editor.status} onChange={(e) => edit({ status: e.target.value })}>{['未掌握', '复习中', '已掌握'].map((value) => <option key={value}>{value}</option>)}</CompactSelect></label>
                </fieldset>
                {editor.id && <p className="text-xs text-slate-500">复习 {editor.reviewCount || 0} 次 · 最近复习：{editor.lastReviewedAt ? new Date(editor.lastReviewedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '尚未记录'}</p>}
                <div className="flex flex-wrap gap-4"><button disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-white">保存错题</button><button type="button" disabled={busy} className="rounded-lg border px-4 py-2 text-sm" onClick={() => { if (canLeave()) void act(async () => { if (editor.id) { const { data } = await axios.get<{ mistake: Entry }>(`/api/mistakes/${editor.id}`); setEditor(data.mistake); } else setEditor(null); setEditing(false); setDirty(false); }); }}>取消编辑</button>
                    {editor.id && <><button type="button" disabled={busy || dirty} className="text-blue-600" onClick={() => void act(async () => { const { data } = await axios.post<{ mistake: Entry }>(`/api/mistakes/${editor.id}/review`, {}); setEditor(data.mistake); setNotice('已记录一次复习，掌握状态可单独修改。'); await reload(); })}>记录一次复习</button>
                    <button type="button" disabled={busy} className="text-red-600" onClick={() => { if (window.confirm('确认删除这道错题？无法恢复。')) void act(async () => { await axios.delete(`/api/mistakes/${editor.id}`); setEditor(null); setDirty(false); await reload(); }); }}>删除错题</button></>}
                </div>
                {dirty && <p className="text-xs text-amber-700">修改后请先保存，再记录复习。</p>}
                
            </form> : <div className="rounded-2xl border bg-white p-6 text-slate-500">选择一道错题查看，或点击“手动录题”。</div>}
        </div>
        <AlertDialog.Root open={deleteOpen} onOpenChange={(open) => { if (!busy) setDeleteOpen(open); }}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20" /><AlertDialog.Content onCloseAutoFocus={(event) => { event.preventDefault(); const target = deleteButton.current ?? batchButton.current; if (target && !target.disabled) target.focus(); else document.getElementById('mistakes-heading')?.focus(); }} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} className="fixed top-1/2 left-1/2 z-50 w-[calc(100%_-_2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-2xl border bg-white p-6 shadow-lg"><AlertDialog.Title className="text-lg font-semibold">删除选中的 {selectedIds.length} 道错题？</AlertDialog.Title><AlertDialog.Description className="text-sm leading-6 text-slate-600">将永久删除所选错题的题目、解析及个人笔记，此操作无法恢复。未选中的错题会保留。</AlertDialog.Description>{dirty && editor?.id && selectedIds.includes(editor.id) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">所选错题包含当前正在编辑的题目，未保存的修改也会丢弃。</p>}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<div className="flex justify-end gap-3"><AlertDialog.Cancel asChild><button disabled={busy} className="rounded-lg border px-4 py-2 text-sm">取消删除</button></AlertDialog.Cancel><button disabled={busy || !selectedIds.length} onClick={() => void deleteSelected()} className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50">{busy ? '正在删除…' : '确认删除'}</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
    </div>;
}

function MistakeReading({ entry, busy, onEdit, onMaster, onReview, onDelete }: { entry: Entry; busy: boolean; onEdit: () => void; onMaster: () => void; onReview: () => void; onDelete: () => void }) {
    return <article className="notebook-detail min-w-0 rounded-2xl border bg-white p-5 sm:p-6">
        <header className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-xl font-semibold">{entry.title}</h2><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600">{entry.subject}</span><span className={`mastery-badge ${entry.status === '已掌握' ? 'is-mastered' : ''}`}>{entry.status === '未掌握' ? '待复习' : entry.status}</span></div></div><button disabled={busy} aria-label="编辑错题" onClick={onEdit} className="rounded-lg border p-2 text-slate-500"><Pencil className="size-4" /></button></header>
        <section className="notebook-detail-section"><h3>题目</h3>{entry.sourceImageUrl && <img src={entry.sourceImageUrl} alt="收藏题目的原始图片" className="my-3 max-h-72 max-w-full rounded-lg border object-contain" loading="lazy" />}<MathMarkdown text={entry.question} /></section>
        <section className="notebook-detail-section"><h3>关键思路</h3><MathMarkdown text={entry.answer || '暂无解析'} /></section>
        <section className="notebook-detail-section"><h3>我的笔记</h3><div className="rounded-xl bg-slate-100 p-3 text-sm leading-7 whitespace-pre-wrap">{entry.notes || '还没有笔记，点击“编辑笔记”记录易错点。'}</div></section>
        <section className="notebook-detail-section"><h3>复习记录</h3><p className="text-sm text-slate-500">已复习 {entry.reviewCount || 0} 次 · 最近复习：{entry.lastReviewedAt ? new Date(entry.lastReviewedAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai' }) : '尚未记录'}</p></section>
        <footer className="mt-5 flex flex-wrap justify-end gap-2 border-t pt-4"><button disabled={busy} onClick={onEdit} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><NotebookPen className="size-4" />编辑笔记</button><button disabled={busy || entry.status === '已掌握'} onClick={onMaster} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm text-white disabled:opacity-50"><Check className="size-4" />{entry.status === '已掌握' ? '已掌握' : '标记为已掌握'}</button><button disabled={busy} onClick={onReview} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><RotateCcw className="size-4" />记录一次复习</button><button disabled={busy} onClick={onDelete} className="px-2 py-2 text-xs text-red-600">删除错题</button></footer>
    </article>;
}


