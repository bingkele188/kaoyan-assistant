import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import axios from 'axios';
import TypingIndicator from './TypingIndicator';
import ChatMessages from './ChatMessages';
import type { Message } from './ChatMessages';
import ChatInput from './ChatInput';
import type { ChatFormData } from './ChatInput';
import { readChatStream } from '../../lib/chat-stream';
import PhotoCapture from '../photo/PhotoCapture';
import { Camera, ArrowLeft, Plus, MessageSquare, MoreHorizontal, RefreshCw, Pencil, Trash2, X, PanelLeft, BookOpen } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { CompactSelect } from '../ui/compact-select';
import { LoadingSkeleton } from '../ui/loading-skeleton';

type Conversation = { id: string; title: string; updatedAt: number };
type History = { conversation: Conversation; messages: Message[]; hasMore: boolean; before: number | null; pending: boolean };
function readError(error: unknown) {
    const message = axios.isAxiosError(error) ? error.response?.data?.error?.message : undefined;
    return typeof message === 'string' ? message : error instanceof Error ? error.message : '请求失败，请检查网络后重试。';
}

export default function ChatBot({ active: isActive = true }: { active?: boolean }) {
    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyClock, setHistoryClock] = useState(() => Date.now());
    useEffect(() => {
        if (!isActive) return;
        const timer = window.setInterval(() => setHistoryClock(Date.now()), 60000);
        return () => window.clearInterval(timer);
    }, [isActive]);
    const [photoMode, setPhotoMode] = useState(false);
    const [photoBusy, setPhotoBusy] = useState(false);
    const [photoSolving, setPhotoSolving] = useState(false);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [moreConversations, setMoreConversations] = useState(false);
    const [history, setHistory] = useState<History | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [collectionNotice, setCollectionNotice] = useState('');
    const [rename, setRename] = useState<string | null>(null);
    const [deleteConfirm, setDeleteConfirm] = useState(false);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [subject, setSubject] = useState('综合备考');
    const [mode, setMode] = useState('知识点讲解');
    const [professionalSubject, setProfessionalSubject] = useState('');
    const [generating, setGenerating] = useState(false);
    const [hasOutput, setHasOutput] = useState(false);
    const messageViewport = useRef<HTMLDivElement | null>(null);
    const followBottom = useRef(true);
    const prependAnchor = useRef<{ height: number; top: number } | null>(null);
    const streamAbort = useRef<AbortController | null>(null);
    const lock = useRef(false);
    const mounted = useRef(false);
    const active = useRef<string | null>(null);
    const loadVersion = useRef(0);
    useLayoutEffect(() => {
        const viewport = messageViewport.current;
        if (viewport && prependAnchor.current) {
            viewport.scrollTop = prependAnchor.current.top + viewport.scrollHeight - prependAnchor.current.height;
            prependAnchor.current = null;
        }
    }, [history?.messages]);
    useEffect(() => {
        const viewport = messageViewport.current;
        if (viewport && followBottom.current) viewport.scrollTop = viewport.scrollHeight;
    }, [history?.messages, generating, hasOutput, loading]);

    // A cancelled fetch can finish before the server releases the pending turn.
    // Reconcile that state instead of leaving the input disabled until a manual refresh.
    const pending = history?.pending ?? false;
    useEffect(() => {
        if (!isActive || !pending || busy || generating || !activeId) return;
        const id = activeId;
        const abort = new AbortController();
        let timer: number;
        async function syncPending() {
            try {
                const { data } = await axios.get<History>(`/api/conversations/${id}/messages`, { signal: abort.signal });
                if (abort.signal.aborted || active.current !== id) return;
                setHistory((previous) => {
                    if (previous?.conversation.id !== id) return previous;
                    const ids = new Set(data.messages.map((message) => message.id));
                    const earlier = previous.messages.filter((message) => !ids.has(message.id));
                    return { ...data, messages: [...earlier, ...data.messages],
                        before: earlier.length ? previous.before : data.before,
                        hasMore: earlier.length ? previous.hasMore : data.hasMore };
                });
                if (!data.pending) return;
            } catch (err) {
                if (abort.signal.aborted) return;
                setError(readError(err));
            }
            if (!abort.signal.aborted) timer = window.setTimeout(() => void syncPending(), 1500);
        }
        timer = window.setTimeout(() => void syncPending(), 250);
        return () => { window.clearTimeout(timer); abort.abort(); };
    }, [isActive, pending, busy, generating, activeId]);

    async function list(offset = 0) {
        const { data } = await axios.get<{ conversations: Conversation[]; hasMore: boolean }>('/api/conversations', { params: { offset } });
        if (!mounted.current) return;
        setConversations((previous) => offset ? [...previous, ...data.conversations.filter((item) => !previous.some((old) => old.id === item.id))] : data.conversations);
        setMoreConversations(data.hasMore);
        return data.conversations;
    }
    async function open(id: string) {
        setPhotoMode(false);
        const version = ++loadVersion.current;
        active.current = id;
        setActiveId(id);
        followBottom.current = true;
        setLoading(true); setError(''); setRename(null); setDeleteConfirm(false); setHistory(null);
        try {
            const { data } = await axios.get<History>(`/api/conversations/${id}/messages`);
            if (mounted.current && version === loadVersion.current) setHistory(data);
        } catch (err) { if (mounted.current && version === loadVersion.current) setError(readError(err)); }
        finally { if (mounted.current && version === loadVersion.current) setLoading(false); }
    }
    async function refresh() {
        if (active.current) await open(active.current);
        else {
            setLoading(true); setError('');
            try {
                const items = await list();
                if (items?.[0] && mounted.current) await open(items[0].id);
            } catch (err) { if (mounted.current) setError(readError(err)); }
            finally { if (mounted.current) setLoading(false); }
        }
    }
    useEffect(() => {
        mounted.current = true;
        const controller = new AbortController();
        void axios.get<{ conversations: Conversation[]; hasMore: boolean }>('/api/conversations', { signal: controller.signal })
            .then(async ({ data }) => {
                if (controller.signal.aborted) return;
                setConversations(data.conversations); setMoreConversations(data.hasMore);
                if (data.conversations[0]) await open(data.conversations[0].id);
                else setLoading(false);
            })
            .catch((err: unknown) => { if (!controller.signal.aborted) { setError(readError(err)); setLoading(false); } });
        return () => { mounted.current = false; controller.abort(); streamAbort.current?.abort(); };
    }, []);

    async function action(task: () => Promise<void>) {
        if (lock.current) return false;
        lock.current = true; setBusy(true); setError('');
        try { await task(); return true; }
        catch (err) { if (mounted.current) setError(readError(err)); return false; }
        finally { lock.current = false; if (mounted.current) { setBusy(false); setGenerating(false); } }
    }
    async function create() {
        await action(async () => {
            const { data } = await axios.post<{ conversation: Conversation }>('/api/conversations', {});
            if (!mounted.current) return;
            await list(); await open(data.conversation.id);
        });
    }
    async function submit({ prompt }: ChatFormData, photo?: { recognitionId: string; hint: boolean }) {
        return action(async () => {
            setGenerating(true); setHasOutput(false); setCollectionNotice(''); followBottom.current = true;
            let id = active.current;
            if (!id) {
                const { data } = await axios.post<{ conversation: Conversation }>('/api/conversations', {});
                id = data.conversation.id; active.current = id; setActiveId(id);
            }
            const requestId = crypto.randomUUID();
            setHistory((previous) => previous ? { ...previous, messages: [...previous.messages, { id: `${requestId}:user`, role: 'user', content: prompt, status: 'completed' }] } : {
                conversation: { id: id!, title: '新会话', updatedAt: Date.now() }, messages: [{ id: `${requestId}:user`, role: 'user', content: prompt }], hasMore: false, before: null, pending: false,
            });
            let failure: unknown;
            const abort = new AbortController();
            streamAbort.current = abort; setGenerating(true);
            try {
                const response = await fetch(`/api/conversations/${id}/stream`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
                    body: JSON.stringify({ prompt, requestId, subject, mode: photo ? photo.hint ? '启发式提示' : '分步解题' : mode, professionalSubject, ...(photo ? { recognitionId: photo.recognitionId, photoConfirmed: true } : {}) }),
                });
                await readChatStream(response, (text) => {
                    if (!mounted.current) return;
                    setHasOutput(true);
                    setHistory((previous) => {
                        if (!previous) return previous;
                        const botId = `${requestId}:bot`;
                        const exists = previous.messages.some((message) => message.id === botId);
                        return { ...previous, messages: exists ? previous.messages.map((message) => message.id === botId ? { ...message, content: message.content + text } : message) : [...previous.messages, { id: botId, role: 'bot', content: text, status: 'pending' }] };
                    });
                });
            }
            catch (err) { failure = abort.signal.aborted ? new Error('已停止生成；未完成回答不加入后续上下文。') : err; }
            finally { streamAbort.current = null; window.dispatchEvent(new Event('model-usage-changed')); }
            // Always reload the authoritative record, including failed turns.
            if (mounted.current) {
                const { data } = await axios.get<History>(`/api/conversations/${id}/messages`);
                if (mounted.current) setHistory(data);
                await list();
                if (failure) throw failure;
            }
        });
    }
    const disabled = busy || loading || photoBusy;
    const hasPending = history?.pending ?? false;
    const dateGroup = (time: number) => {
        const date = new Date(time).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
        if (date === new Date(historyClock).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })) return '今天';
        if (date === new Date(historyClock - 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })) return '昨天';
        return '更早';
    };
    const historyContent = <>
        <h2 className="mb-5 text-base font-semibold">历史对话</h2>
        <button disabled={disabled} onClick={() => { setHistoryOpen(false); void create(); }} className="mb-5 flex w-full items-center justify-center gap-2 rounded-lg border border-primary bg-white px-3 py-2.5 text-sm font-medium text-primary hover:bg-accent disabled:opacity-50"><Plus className="size-4" aria-hidden="true" />新建会话</button>
        <nav aria-label="历史会话" className="min-h-0 flex-1 overflow-y-auto">
            {conversations.map((item, index) => <div key={item.id}>{(!index || dateGroup(item.updatedAt) !== dateGroup(conversations[index - 1]!.updatedAt)) && <p className="mb-2 px-2 pt-3 text-xs text-muted-foreground">{dateGroup(item.updatedAt)}</p>}<button disabled={busy} onClick={() => { setHistoryOpen(false); void open(item.id); }} aria-current={activeId === item.id ? 'page' : undefined} title={item.title} className={`mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-sm disabled:opacity-50 ${activeId === item.id ? 'bg-accent font-medium text-primary' : 'text-slate-600 hover:bg-slate-50'}`}><MessageSquare className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{item.title}</span></button></div>)}
            {!loading && !conversations.length && <p className="px-2 py-3 text-sm text-muted-foreground">暂无历史会话</p>}
            {moreConversations && <button disabled={disabled} onClick={() => void action(async () => { await list(conversations.length); })} className="p-2 text-sm text-primary">加载更多会话</button>}
        </nav>
        <div className="mt-4 shrink-0 border-t pt-4"><button disabled={busy} aria-pressed={photoMode} onClick={() => { setPhotoMode(true); setHistoryOpen(false); }} className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm disabled:opacity-50 ${photoMode ? 'border-blue-300 bg-accent text-primary' : 'bg-white text-slate-600 hover:border-blue-200 hover:bg-accent'}`}><Camera aria-hidden="true" className="size-4" />拍照答疑</button></div>
    </>;
    return (
        <div className="studio-chat flex h-full min-h-0 gap-4 overflow-hidden">
            <aside className="studio-history hidden w-52 shrink-0 flex-col rounded-2xl border bg-white p-4 xl:flex">{historyContent}</aside>
            <section aria-label="AI 答疑工作区" className="studio-chat-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-white">
                <div className="studio-chat-heading flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-4 sm:px-5">
                    <Dialog.Root open={historyOpen} onOpenChange={setHistoryOpen}><Dialog.Trigger asChild><button aria-label="打开历史对话" className="rounded-lg border p-2 text-slate-500 xl:hidden"><PanelLeft className="size-4" aria-hidden="true" /></button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20" /><Dialog.Content className="slate-side-drawer fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white p-5 shadow-lg"><Dialog.Title className="sr-only">历史对话</Dialog.Title><Dialog.Description className="sr-only">选择历史会话，创建新会话或使用拍照答疑。</Dialog.Description><Dialog.Close asChild><button aria-label="关闭历史对话" className="absolute top-4 right-4 rounded-lg p-1 text-muted-foreground"><X className="size-4" /></button></Dialog.Close>{historyContent}</Dialog.Content></Dialog.Portal></Dialog.Root>
                    <div className="min-w-0 flex-1"><h1 className="text-2xl font-semibold tracking-tight">{photoMode ? '拍照答疑' : 'AI 答疑'}</h1><p className="mt-1 max-w-72 truncate text-xs text-muted-foreground">{history?.conversation.title || '把问题讲清楚，把知识学扎实'}</p></div>
                    {photoMode && <button disabled={photoBusy} onClick={() => setPhotoMode(false)} className="flex items-center gap-1 text-sm text-slate-500 hover:text-blue-600 disabled:opacity-50"><ArrowLeft aria-hidden="true" className="size-4" />返回会话</button>}
                    <div className="flex max-w-full flex-wrap items-center gap-2">
                        <CompactSelect ariaLabel="科目" disabled={disabled} value={subject} onChange={(e) => setSubject(e.target.value)} className="w-28 rounded-lg border bg-white px-2.5 py-2 text-xs">{['综合备考', '考研数学', '考研英语', '考研政治', '专业课'].map((value) => <option key={value}>{value}</option>)}</CompactSelect>
                        {subject === '专业课' && <input aria-label="专业课名称" placeholder="例如：计算机408" maxLength={80} disabled={disabled} value={professionalSubject} onChange={(e) => setProfessionalSubject(e.target.value)} className="w-28 rounded-lg border bg-white px-2 py-2 text-xs" />}
                        <CompactSelect ariaLabel="学习模式" disabled={disabled} value={mode} onChange={(e) => setMode(e.target.value)} className="w-32 rounded-lg border bg-white px-2.5 py-2 text-xs">{['知识点讲解', '分步解题', '启发式提示', '英语作文批改', '复习建议'].map((value) => <option key={value}>{value}</option>)}</CompactSelect>
                        {generating && <button onClick={() => streamAbort.current?.abort()} className="rounded-lg border border-red-200 px-2 py-2 text-xs text-red-600">停止生成</button>}
                        {!photoMode && <details className="relative"><summary aria-label="会话操作" className="flex list-none rounded-lg p-2 text-muted-foreground hover:bg-slate-50"><MoreHorizontal className="size-5" aria-hidden="true" /></summary><div className="absolute top-full right-0 z-30 mt-2 w-36 space-y-1 rounded-xl border bg-white p-1.5 shadow-sm"><button disabled={disabled} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void action(refresh); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="size-3.5" />刷新记录</button>{history && <><button disabled={disabled} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); setRename(history.conversation.title); setDeleteConfirm(false); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50"><Pencil className="size-3.5" />重命名</button><button disabled={disabled || hasPending} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); setDeleteConfirm(true); setRename(null); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 className="size-3.5" />删除</button></>}</div></details>}
                    </div>
                </div>
                <div className={photoMode ? 'hidden' : 'contents'}>
                {rename !== null && history && <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                    await axios.patch(`/api/conversations/${history.conversation.id}`, { title: rename });
                    await open(history.conversation.id); await list();
                }); }} className="flex flex-wrap gap-2"><input aria-label="会话名称" value={rename} onChange={(event) => setRename(event.target.value)} required maxLength={60} disabled={busy} className="min-w-0 flex-1 rounded border bg-white px-2" /><button disabled={busy || !rename.trim()} className="text-blue-600">保存</button><button type="button" disabled={busy} onClick={() => setRename(null)}>取消</button></form>}
                {deleteConfirm && history && <div className="flex flex-wrap gap-3 rounded border border-red-200 bg-red-50 p-3 text-sm"><p>删除此会话及全部消息？此操作无法恢复。</p><button disabled={busy} className="text-red-600" onClick={() => void action(async () => {
                    await axios.delete(`/api/conversations/${history.conversation.id}`);
                    active.current = null; setActiveId(null); setHistory(null); setDeleteConfirm(false);
                    const items = await list(); if (items?.[0]) await open(items[0].id);
                })}>确认删除</button><button disabled={busy} onClick={() => setDeleteConfirm(false)}>取消</button></div>}
                <div className="relative min-h-0 flex-1">
                <div ref={messageViewport} onScroll={(event) => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="h-full overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 [overflow-anchor:none]" aria-label="对话消息" aria-busy={loading || generating}>
                    <div className="mx-auto w-full max-w-[80rem]">
                    {loading ? <LoadingSkeleton label="正在加载记录…" cards={1} /> : <>
                        {history?.hasMore && <button disabled={disabled} className="mb-3 text-sm text-blue-600" onClick={() => void action(async () => {
                            const { data } = await axios.get<History>(`/api/conversations/${history.conversation.id}/messages`, { params: { before: history.before } });
                            const viewport = messageViewport.current;
                            if (viewport) { followBottom.current = false; prependAnchor.current = { height: viewport.scrollHeight, top: viewport.scrollTop }; }
                            setHistory((previous) => previous ? { ...previous, messages: [...data.messages, ...previous.messages], hasMore: data.hasMore, before: data.before } : previous);
                        })}>加载更早消息</button>}
                        {!history?.messages.length && <div className="flex min-h-56 flex-col items-center justify-center gap-3 py-12 text-center"><span className="rounded-2xl bg-accent p-4 text-primary"><BookOpen className="size-8" aria-hidden="true" /></span><h2 className="text-xl font-semibold">今天，想弄懂什么？</h2><p className="max-w-sm text-sm leading-6 text-muted-foreground">从一个知识点或一道题开始，我们一起把思路理清。你也可以继续追问。</p></div>}
                        <ChatMessages messages={history?.messages || []} collecting={busy} onCollect={(message) => {
                            if (!active.current || !message.id) return;
                            const conversationId = active.current;
                            void action(async () => {
                                await axios.post('/api/mistakes/from-chat', { conversationId, requestId: message.id!.split(':')[0], subject: subject === '专业课' ? professionalSubject.trim() || '专业课' : subject });
                                setCollectionNotice('已收藏到错题本（重复点击不会重复录入），进入错题本即可查看。');
                            });
                        }} />
                        {generating && <TypingIndicator answering={hasOutput} photo={photoSolving} />}
                    </>}
                    </div>
                </div>
                </div>
                <footer className="shrink-0 bg-white px-3 pb-3 sm:px-6">
                <div className="mx-auto w-full max-w-[80rem]">
                <div className="flex h-8 min-w-0 items-center overflow-hidden text-xs">
                    <p role={error ? 'alert' : 'status'} title={error || collectionNotice} className={`truncate ${error ? 'text-red-600' : collectionNotice ? 'text-green-700' : 'text-slate-500'}`}>{error || collectionNotice || (hasPending ? '该会话有请求在处理，请稍后刷新记录。' : generating ? hasOutput ? '正在生成回答…' : '助手正在思考…' : 'AI 内容仅供学习参考，请核实关键结论。')}</p>
                </div>
                <ChatInput onSubmit={submit} disabled={disabled || hasPending || (!history && !!activeId)} />
                </div>
                </footer>
                </div>
                {(photoMode || photoSolving) && isActive && <div className={photoMode ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}><PhotoCapture active={isActive} subject={subject} setSubject={setSubject} onBusyChange={setPhotoBusy} onSolve={async (prompt, recognitionId, hint) => {
                    setPhotoSolving(true); setPhotoMode(false);
                    const success = await submit({ prompt }, { recognitionId, hint });
                    if (mounted.current) { if (!success) setPhotoMode(true); setPhotoSolving(false); }
                    return success;
                }} /></div>}
            </section>
        </div>
    );
}






