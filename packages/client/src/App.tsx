import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { House, MessageSquare, CalendarDays, NotebookPen, Layers, Settings2, Menu, X, ChevronRight, UserRound, LogOut } from 'lucide-react';
import { BrandMark } from './components/ui/brand-mark';
import ChatBot from './components/chat/ChatBot';
import AuthGate from './components/auth/AuthGate';
import StudyPlanner from './components/study/StudyPlanner';
import MistakeNotebook from './components/mistakes/MistakeNotebook';
import Dashboard from './components/dashboard/Dashboard';
import UsagePanel from './components/dashboard/UsagePanel';
import ResourceLibrary from './components/library/ResourceLibrary';
import { useAuthSession } from './lib/auth-session';
import { isWorkspacePage, readWorkspacePage, writeWorkspaceSearch } from './lib/workspace-navigation';

const pages = [
    { id: 'home', title: '学习首页', icon: House },
    { id: 'chat', title: 'AI 答疑', icon: MessageSquare },
    { id: 'study', title: '学习计划', icon: CalendarDays },
    { id: 'mistakes', title: '错题本', icon: NotebookPen },
    { id: 'library', title: '考研资料库', icon: Layers },
];

function Workspace() {
    const { user, busy, logout } = useAuthSession();
    const [tab, setTab] = useState(() => readWorkspacePage(window.location.search));
    const [drawer, setDrawer] = useState(false);
    const [settings, setSettings] = useState(false);
    useEffect(() => {
        const restore = () => { setTab(readWorkspacePage(window.location.search)); setDrawer(false); };
        window.addEventListener('popstate', restore);
        return () => window.removeEventListener('popstate', restore);
    }, []);
    function navigate(next: string) {
        if (!isWorkspacePage(next)) return;
        const url = `${window.location.pathname}${writeWorkspaceSearch(window.location.search, next)}${window.location.hash}`;
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== url) window.history.pushState(null, '', url);
        setTab(next); setDrawer(false);
    }
    const current = pages.find((page) => page.id === tab)!;
    const navigation = <>
        <div className="studio-brand"><BrandMark className="studio-brand-mark" /><div><p>考研备考助手</p><small>RESEARCH WORKBENCH</small></div></div>
        <p className="studio-nav-label">学习工作台</p>
        <nav aria-label="学习功能" className="space-y-2">{pages.map(({ id, title, icon: Icon }) => <button key={id} aria-current={tab === id ? 'page' : undefined} aria-pressed={tab === id} onClick={() => navigate(id)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm ${tab === id ? 'bg-accent font-semibold text-primary' : 'text-slate-600 hover:bg-slate-100'}`}><Icon className="size-5 shrink-0" strokeWidth={1.7} aria-hidden="true" />{title}</button>)}</nav>
        <div className="studio-nav-note" aria-hidden="true"><div className="studio-orbit"><span /><i>✦</i><b /></div><p>慢一点也没关系。<br />每一步，都算数。</p></div>
        <div className="studio-account border-t pt-4"><button onClick={() => { setDrawer(false); setSettings(true); }} aria-label="账户设置" className="flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-slate-100"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-primary"><UserRound className="size-5" aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{user.username}</span><span className="mt-0.5 block text-xs text-muted-foreground">我的学习账号</span></span><Settings2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /></button></div>
    </>;
    return <div className={`workspace-shell studio-workspace slate-workspace flex h-full min-h-0 overflow-hidden ${tab === 'study' || tab === 'mistakes' ? 'reference-workspace' : ''}`}>
        <aside className="workspace-navigation hidden w-56 shrink-0 flex-col border-r bg-white px-3 py-6 lg:flex">{navigation}</aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="workspace-topbar flex h-14 shrink-0 items-center justify-between gap-3 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                    <Dialog.Root open={drawer} onOpenChange={setDrawer}><Dialog.Trigger asChild><button aria-label="打开导航" className="rounded-lg p-2 text-slate-600 hover:bg-white lg:hidden"><Menu className="size-5" aria-hidden="true" /></button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20" /><Dialog.Content className="studio-navigation-drawer fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white px-4 py-6 shadow-lg"><Dialog.Title className="sr-only">学习导航</Dialog.Title><Dialog.Description className="sr-only">选择学习功能，或打开账户设置。</Dialog.Description><Dialog.Close asChild><button aria-label="关闭导航" className="absolute top-3 right-3 rounded-lg p-1.5 text-muted-foreground"><X className="size-4" /></button></Dialog.Close>{navigation}</Dialog.Content></Dialog.Portal></Dialog.Root>
                    <div className="flex min-w-0 items-center gap-2 text-sm"><span className="hidden text-muted-foreground sm:inline">学习工作台</span><ChevronRight className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" /><span className="truncate font-medium text-primary">{current.title}</span></div>
                </div>
                <div className="flex shrink-0 items-center gap-3"><UsagePanel /><button aria-label="查看学习账号" title={user.username} onClick={() => setSettings(true)} className="flex size-8 items-center justify-center rounded-full bg-accent text-primary"><UserRound className="size-4" aria-hidden="true" /></button></div>
            </header>
            <div className="workspace-content min-h-0 flex-1 overflow-hidden px-3 pb-3 sm:px-6 sm:pb-6">
                <div className={`h-full min-h-0 ${tab === 'home' ? '' : 'hidden'}`}><Dashboard active={tab === 'home'} navigate={navigate} /></div>
                <div className={`h-full min-h-0 ${tab === 'chat' ? '' : 'hidden'}`}><ChatBot active={tab === 'chat'} /></div>
                <div className={`h-full min-h-0 ${tab === 'study' ? '' : 'hidden'}`}><StudyPlanner onShowMistakes={() => navigate('mistakes')} /></div>
                <div className={`h-full min-h-0 ${tab === 'mistakes' ? '' : 'hidden'}`}><MistakeNotebook active={tab === 'mistakes'} /></div>
                <div className={`h-full min-h-0 ${tab === 'library' ? '' : 'hidden'}`}><ResourceLibrary active={tab === 'library'} /></div>
            </div>
        </div>
        <Dialog.Root open={settings} onOpenChange={setSettings}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20" /><Dialog.Content className="slate-settings-dialog fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 space-y-5 rounded-2xl border bg-white p-6 shadow-lg"><Dialog.Title className="text-lg font-semibold">账户与使用</Dialog.Title><Dialog.Description className="text-sm text-muted-foreground">管理当前学习账号，查看 AI 使用情况。</Dialog.Description><div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><UserRound className="size-6 text-primary" aria-hidden="true" /><span className="min-w-0 break-all text-sm font-medium">{user.username}</span></div><UsagePanel /><button disabled={busy} onClick={() => void logout()} className="flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"><LogOut className="size-4" aria-hidden="true" />{busy ? '正在退出…' : '退出登录'}</button><Dialog.Close asChild><button aria-label="关闭账户设置" className="absolute top-4 right-4 rounded-lg p-1 text-muted-foreground"><X className="size-4" /></button></Dialog.Close></Dialog.Content></Dialog.Portal></Dialog.Root>
    </div>;
}

export default function App() { return <AuthGate><Workspace /></AuthGate>; }
