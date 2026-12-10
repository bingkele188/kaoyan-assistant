import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { BookOpen, ExternalLink, Search, Star, Video, RotateCcw, Library, Check, Bookmark, ArrowLeft } from 'lucide-react';
import { CompactSelect } from '../ui/compact-select';
import { LoadingSkeleton } from '../ui/loading-skeleton';
import { subjects, subjectIds, learningStages, resourceTypes, englishScopes } from '../../../../shared/library';
import type { Subject } from '../../../../shared/library';
import { defaultView, readLibraryView, writeLibrarySearch, librarySubjectStorage } from '../../lib/library-state';
import type { LibraryView } from '../../lib/library-state';

type Resource = {
    id: string; subject: Subject; title: string; type: string; module: string; stages: string[];
    description: string; source: string; url: string; teacher?: string; materialType?: string;
    tags: string[]; featured: boolean; lastVerifiedDate: string; availability: string; favorite: boolean;
    englishScope?: string; examYear?: number | null;
};
type Result = { subject: Subject; resources: Resource[]; total: number; catalogTotal: number; favoriteTotal: number; examYears: number[] };
const message = (error: unknown) => axios.isAxiosError(error) ? error.response?.data?.error?.message || '请求失败，请检查网络后重试。' : '请求失败，请重试。';
function initialView() {
    let remembered: string | null = null;
    try { remembered = localStorage.getItem(librarySubjectStorage); } catch { /* storage may be unavailable */ }
    return readLibraryView(window.location.search, remembered);
}
const selectedClass = 'border-[#27645F] bg-[#E9F2F0] font-semibold text-[#27645F]';
const selectClass = 'w-full rounded-xl border border-[#DFE8EA] bg-white px-3 py-2.5 text-sm text-[#33414E]';

export default function ResourceLibrary({ active }: { active: boolean }) {
    const [view, setView] = useState(initialView);
    const [version, setVersion] = useState(0);
    const [result, setResult] = useState<Result | null>(null);
    const [readyKey, setReadyKey] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState<{ subject: Subject; text: string } | null>(null);
    const [pending, setPending] = useState<string[]>([]);
    const locks = useRef(new Set<string>());
    const { subject, q, module, type, stage, englishScope, examYear, favorites } = view;
    const config = subjects[subject];
    const requestKey = JSON.stringify([view, version]);
    const loading = readyKey !== requestKey;
    const current = !loading && !error && result?.subject === subject ? result : null;
    const filtered = Boolean(q || module || type || stage || englishScope || examYear);
    function patch(next: Partial<LibraryView>) { setView((value) => ({ ...value, ...next })); setNotice(null); }
    function reset() { setView(defaultView(subject, favorites)); setNotice(null); }
    function switchSubject(next: Subject) { setView(defaultView(next, favorites)); setNotice(null); }

    useEffect(() => {
        const restore = () => { setView(initialView()); setNotice(null); };
        window.addEventListener('popstate', restore);
        return () => window.removeEventListener('popstate', restore);
    }, []);
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 3200);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useEffect(() => {
        if (!active) return;
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${writeLibrarySearch(window.location.search, view)}${window.location.hash}`);
        try { localStorage.setItem(librarySubjectStorage, subject); } catch { /* URL works without storage */ }
    }, [active, view, subject]);
    useEffect(() => {
        if (!active) return;
        const abort = new AbortController();
        const timer = window.setTimeout(() => {
            const params = { subject, q, module, type, stage, favorites: favorites ? '1' : '0',
                ...(subject === 'english' ? { englishScope } : {}), ...(subject === 'politics' ? { examYear } : {}) };
            void axios.get<Result>('/api/library', { params, signal: abort.signal })
                .then(({ data }) => { if (!abort.signal.aborted) { setResult(data); setError(''); } })
                .catch((err: unknown) => { if (!abort.signal.aborted) setError(message(err)); })
                .finally(() => { if (!abort.signal.aborted) setReadyKey(requestKey); });
        }, 200);
        return () => { window.clearTimeout(timer); abort.abort(); };
    }, [active, subject, q, module, type, stage, englishScope, examYear, favorites, requestKey]);

    async function toggle(resource: Resource) {
        if (locks.current.has(resource.id)) return;
        const nextFavorite = !resource.favorite;
        const snapshot = result;
        locks.current.add(resource.id); setPending([...locks.current]); setNotice(null);
        setResult((previous) => {
            if (!previous || previous.subject !== resource.subject) return previous;
            const resources = nextFavorite
                ? previous.resources.map((item) => item.id === resource.id ? { ...item, favorite: true } : item)
                : favorites
                    ? previous.resources.filter((item) => item.id !== resource.id)
                    : previous.resources.map((item) => item.id === resource.id ? { ...item, favorite: false } : item);
            return {
                ...previous,
                resources,
                favoriteTotal: Math.max(0, previous.favoriteTotal + (nextFavorite ? 1 : -1)),
                total: favorites && !nextFavorite ? Math.max(0, previous.total - 1) : previous.total,
            };
        });
        try {
            const path = `/api/library/favorites/${encodeURIComponent(resource.id)}`;
            if (resource.favorite) await axios.delete(path); else await axios.put(path, {});
            setNotice({ subject: resource.subject, text: resource.favorite ? '已取消收藏。' : '已收藏，可在本学科“我的收藏”中查看。' });
        } catch (err) {
            setResult(snapshot);
            setNotice({ subject: resource.subject, text: `${message(err)} 收藏失败，已恢复原状态。` });
        } finally {
            locks.current.delete(resource.id); setPending([...locks.current]);
        }
    }
    const emptyTitle = !current?.catalogTotal ? '当前学科暂无资源' : favorites && !current.favoriteTotal ? `暂无${config.label}收藏` : '暂无匹配结果';
    const years = result?.subject === subject ? result.examYears : [];
    return <section aria-label="考研资料库" className="work-page library-page text-[#33414E]">
        <div className="space-y-5">
            <header className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3"><span className="hidden rounded-xl bg-[#E9F2F0] p-2.5 text-[#27645F] sm:inline-flex"><Library className="size-6" aria-hidden="true" /></span><div className="min-w-0"><h1>考研资料库</h1><p className="mt-2 text-sm text-[#74818C]">精选公开课程与学习资料，按学科找到适合自己的内容。</p></div></div>
                <button aria-label="我的收藏" aria-pressed={favorites} title={favorites ? '返回全部资源' : `查看${config.label}收藏`} onClick={() => patch({ favorites: !favorites })} className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#27645F] sm:px-4 sm:py-2.5 ${favorites ? selectedClass : 'border-[#CBD7DB] bg-white text-[#5D6B76] hover:border-[#27645F] hover:text-[#27645F]'}`}><Bookmark className={`size-4 sm:size-5 ${favorites ? 'fill-current' : ''}`} aria-hidden="true" /><span>我的收藏</span>{Boolean(current?.favoriteTotal) && <span className="rounded-md bg-[#E9F2F0] px-1.5 py-0.5 text-xs text-[#27645F]">{current?.favoriteTotal}</span>}</button>
            </header>
            <div role="tablist" aria-label="资料学科" className="flex gap-2 overflow-x-auto">
                {subjectIds.map((id, index) => <button key={id} id={`library-subject-${id}`} role="tab" aria-selected={subject === id} aria-controls="library-content" tabIndex={subject === id ? 0 : -1} onClick={() => switchSubject(id)} onKeyDown={(event) => {
                    let next: number;
                    if (event.key === 'ArrowRight') next = (index + 1) % subjectIds.length;
                    else if (event.key === 'ArrowLeft') next = (index + subjectIds.length - 1) % subjectIds.length;
                    else if (event.key === 'Home') next = 0;
                    else if (event.key === 'End') next = subjectIds.length - 1;
                    else return;
                    event.preventDefault(); const nextId = subjectIds[next]!; switchSubject(nextId); document.getElementById(`library-subject-${nextId}`)?.focus();
                }} className={`flex min-w-20 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm transition-colors ${subject === id ? selectedClass : 'border-[#DFE8EA] bg-white text-[#74818C] hover:bg-[#E9F2F0]'}`}>{subject === id && <Check className="size-4" aria-hidden="true" />}{subjects[id].label}</button>)}
            </div>
            <div id="library-content" role="tabpanel" aria-labelledby={`library-subject-${subject}`} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[#74818C]">{favorites ? `正在查看${config.label} · 我的收藏` : config.description}</p>{favorites && <button onClick={() => patch({ favorites: false })} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#27645F] hover:bg-[#E9F2F0]"><ArrowLeft className="size-3.5" aria-hidden="true" />返回全部资源</button>}</div>
                <div className="library-filters space-y-3 rounded-2xl border border-[#DFE8EA] bg-white p-4">
                    <label className="relative block"><Search className="absolute top-3 left-3 size-5 text-[#74818C]" aria-hidden="true" /><span className="sr-only">搜索{config.label}资料</span><input value={q} maxLength={160} onChange={(e) => patch({ q: e.target.value })} placeholder={`搜索${config.label}标题、老师、知识点或标签…`} type="search" className="w-full min-w-0 rounded-xl border border-[#DFE8EA] bg-[#F4F6F8] py-2.5 pr-3 pl-10 text-sm outline-none focus:border-[#27645F] focus:ring-2 focus:ring-[#E9F2F0]" /></label>
                    <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4">
                        <label className="col-span-2 space-y-1 text-xs text-[#74818C] md:col-span-1"><span>知识模块</span><CompactSelect ariaLabel="知识模块" value={module} onChange={(e) => patch({ module: e.target.value })} className={selectClass}><option value="">全部知识模块</option>{config.modules.map((m) => <option key={m}>{m}</option>)}</CompactSelect></label>
                        <label className="space-y-1 text-xs text-[#74818C]"><span>资源类型</span><CompactSelect ariaLabel="资源类型" value={type} onChange={(e) => patch({ type: e.target.value })} className={selectClass}><option value="">全部资源类型</option>{resourceTypes.map((t) => <option key={t}>{t}</option>)}</CompactSelect></label>
                        <label className="space-y-1 text-xs text-[#74818C]"><span>学习阶段</span><CompactSelect ariaLabel="学习阶段" value={stage} onChange={(e) => patch({ stage: e.target.value })} className={selectClass}><option value="">全部学习阶段</option>{learningStages.map((s) => <option key={s}>{s}</option>)}</CompactSelect></label>
                        {subject === 'english' && <label className="space-y-1 text-xs text-[#74818C]"><span>英语适用范围</span><CompactSelect ariaLabel="英语适用范围" value={englishScope} onChange={(e) => patch({ englishScope: e.target.value })} className={selectClass}><option value="">全部适用范围</option>{englishScopes.map((scope) => <option key={scope}>{scope}</option>)}</CompactSelect></label>}
                        {subject === 'politics' && <label className="space-y-1 text-xs text-[#74818C]"><span>适用考试年份</span><CompactSelect ariaLabel="适用考试年份" value={examYear} onChange={(e) => patch({ examYear: e.target.value })} className={selectClass}><option value="">全部年份</option><option value="通用">通用（未绑定年份）</option>{[...new Set([...(years || []), ...(examYear && examYear !== '通用' ? [Number(examYear)] : [])])].sort((a, b) => b - a).map((year) => <option key={year} value={String(year)}>{year} 考研</option>)}</CompactSelect></label>}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2"><p aria-live="polite" className="text-xs text-[#74818C]">{loading ? `正在加载${config.label}资料…` : error ? '加载失败' : `匹配 ${current?.total ?? 0} 项 / ${config.label}上架 ${current?.catalogTotal ?? 0} 项${favorites ? ` · 本学科收藏 ${current?.favoriteTotal ?? 0} 项` : ''}`}</p><button onClick={reset} disabled={!filtered} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#74818C] hover:bg-[#F4F6F8] disabled:opacity-40"><RotateCcw className="size-3.5" aria-hidden="true" />重置筛选</button></div>
                </div>
                <p className="text-xs leading-5 text-[#74818C]">人工精选，无实时热度排名。免费范围详见卡片，外链访问不消耗 AI 额度。{subject === 'english' && '选择英语一/二时也包含标记为通用的资源。'}{subject === 'politics' && '分类仅供整理，不声明等同最新考试大纲；往年课程不代表当年考点。'}</p>
                {loading ? <LoadingSkeleton label={`正在加载${config.label}资料…`} />
                    : error ? <div role="alert" className="rounded-2xl border border-[#DFE8EA] bg-white p-8 text-center"><p className="text-sm text-red-600">{error}</p><button onClick={() => setVersion((v) => v + 1)} className="mt-3 text-sm text-[#27645F]">重新加载</button></div>
                    : !current?.resources.length ? <div className="rounded-2xl border border-dashed border-[#DFE8EA] bg-white px-4 py-10 text-center"><BookOpen className="mx-auto mb-3 size-8 text-slate-300" aria-hidden="true" /><h2 className="font-semibold">{emptyTitle}</h2><p className="mt-2 text-sm text-[#74818C]">{!current?.catalogTotal ? '维护者尚未收录可核实的资源，请稍后再来。' : favorites && !current.favoriteTotal ? '在本学科全部资源中点击收藏，建立自己的学习清单。' : module ? '该模块或筛选条件下暂未收录匹配资源，可切换模块或重置筛选。' : '试试其他关键词，或重置筛选条件。'}</p><button onClick={favorites && !current?.favoriteTotal ? () => patch({ favorites: false }) : reset} className="mt-4 text-sm text-[#27645F]">{favorites && !current?.favoriteTotal ? '浏览本学科资源' : '重置筛选'}</button></div>
                    : <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">{current.resources.map((resource) => <ResourceCard key={resource.id} resource={resource} pending={pending.includes(resource.id)} toggle={toggle} />)}</div>}
            </div>
        </div>
        {notice?.subject === subject && <div className="library-toast" role="status">{notice.text}</div>}
    </section>;
}

function ResourceCard({ resource, pending, toggle }: { resource: Resource; pending: boolean; toggle: (resource: Resource) => Promise<void> }) {
    return <article data-resource-type={resource.type} className="library-resource-card flex min-w-0 flex-col rounded-2xl border border-[#DFE8EA] bg-white p-5 transition-colors hover:border-slate-300">
        <div className="mb-3 flex items-center justify-between gap-2"><div className="flex flex-wrap items-center gap-2 text-xs text-[#74818C]"><span className="inline-flex items-center gap-1 rounded-lg bg-[#F4F6F8] px-2 py-1">{resource.type === '视频课程' ? <Video className="size-3.5" aria-hidden="true" /> : <BookOpen className="size-3.5" aria-hidden="true" />}{resource.type}</span>{resource.featured && <span className="rounded-lg bg-[#F2F5F6] px-2 py-1 text-[#6F7D88]">人工精选</span>}</div><button aria-label={`${resource.favorite ? '取消收藏' : '收藏'}：${resource.title}`} aria-pressed={resource.favorite} title={pending ? '保存中…' : resource.favorite ? '取消收藏' : '收藏资料'} disabled={pending} onClick={() => void toggle(resource)} className="library-star shrink-0 rounded-lg p-2 disabled:opacity-50"><Star className={`size-[18px] ${resource.favorite ? 'fill-current' : ''}`} aria-hidden="true" /></button></div>
        <h2 className="break-words text-base leading-6 font-semibold">{resource.title}</h2>
        <p className="resource-meta-line mt-2 leading-5 text-[#74818C]">{subjects[resource.subject].label} · {resource.module}</p>
        <p className="resource-meta-line mt-1 leading-5 text-[#74818C]">{resource.teacher ? `老师 / 发布方：${resource.teacher}` : `资料类型：${resource.materialType}`}</p>
        <div className="resource-tag-list mt-3 flex flex-wrap gap-1.5">{resource.stages.map((s) => <span key={s} className="rounded-md bg-[#F4F6F8] px-2 py-0.5 text-xs text-[#74818C]">{s}</span>)}{resource.englishScope && <span className="rounded-md bg-[#F2F5F6] px-2 py-0.5 text-xs text-[#6F7D88]">适用：{resource.englishScope}</span>}{resource.subject === 'politics' && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{resource.examYear ? `适用：${resource.examYear} 考研` : '通用 · 未绑定考试年份'}</span>}</div>
        <p className="resource-description mt-3 leading-6 text-[#74818C]">{resource.description}</p>
        <div className="resource-tag-list mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[#74818C]">{resource.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>
        <div className="library-resource-bottom mt-auto">
            <details className="library-more"><summary>核验与免费范围</summary><div><p>核验日期：{resource.lastVerifiedDate}</p><p>{resource.availability}</p></div></details>
            <div className="library-resource-foot"><span>来源：{resource.source}</span><a href={resource.url} target="_blank" rel="noopener noreferrer" className="library-resource-link">{resource.type === '视频课程' ? '前往课程' : '查看资料'}<ExternalLink className="size-3.5" aria-hidden="true" /><span className="sr-only">：{resource.title}（新标签页）</span></a></div>
        </div>
    </article>;
}

