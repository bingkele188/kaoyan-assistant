import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import axios from 'axios';
import { AuthSessionContext } from '../../lib/auth-session';
import { BrandMark } from '../ui/brand-mark';

type User = { id: string; username: string };
function errorMessage(error: unknown) {
    return axios.isAxiosError(error) && typeof error.response?.data?.error?.message === 'string'
        ? error.response.data.error.message : '网络连接失败，请稍后重试。';
}

function Brand({ className = '' }: { className?: string }) {
    return (
        <div className={`auth-brand ${className}`.trim()}>
            <BrandMark className="auth-brand-mark" />
            <div>
                <span className="auth-brand-name">考研备考助手</span>
                <span className="auth-brand-sub">RESEARCH WORKBENCH</span>
            </div>
        </div>
    );
}

function AuthBoot({ error, retry }: { error?: string; retry?: () => void }) {
    return (
        <main className="auth-boot">
            <Brand className="auth-brand--boot" />
            {error ? (
                <div className="auth-boot-body">
                    <p role="alert" className="auth-boot-message">{error}</p>
                    {retry && <button className="auth-boot-action" onClick={retry}>重新连接</button>}
                </div>
            ) : (
                <div className="auth-boot-body">
                    <p role="status" className="auth-boot-label">正在准备学习工作台…</p>
                    <span className="auth-boot-line" aria-hidden="true" />
                </div>
            )}
        </main>
    );
}

export default function AuthGate({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [unavailable, setUnavailable] = useState(false);
    const [register, setRegister] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');

    async function loadUser() {
        setLoading(true);
        setUnavailable(false);
        setError('');
        try { setUser((await axios.get<{ user: User }>('/api/auth/me')).data.user); }
        catch (err) {
            setUser(null);
            if (!axios.isAxiosError(err) || err.response?.status !== 401) {
                setUnavailable(true);
                setError(errorMessage(err));
            }
        } finally { setLoading(false); }
    }
    useEffect(() => {
        const controller = new AbortController();
        void axios.get<{ user: User }>('/api/auth/me', { signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setUser(data.user); })
            .catch((err: unknown) => {
                if (controller.signal.aborted) return;
                if (!axios.isAxiosError(err) || err.response?.status !== 401) {
                    setUnavailable(true);
                    setError(errorMessage(err));
                }
            })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        const interceptor = axios.interceptors.response.use((response) => response, (err) => {
            if (axios.isAxiosError(err) && err.response?.status === 401 && !err.config?.url?.startsWith('/api/auth/')) {
                setUser(null);
                setPassword('');
                setError('登录已过期，请重新登录。');
            }
            return Promise.reject(err);
        });
        return () => { controller.abort(); axios.interceptors.response.eject(interceptor); };
    }, []);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        if (register && password !== confirmation) { setError('两次输入的密码不一致。'); return; }
        setBusy(true); setError('');
        try {
            const result = await axios.post<{ user: User }>(`/api/auth/${register ? 'register' : 'login'}`, { username, password });
            setPassword(''); setConfirmation(''); setUser(result.data.user);
        } catch (err) { setError(errorMessage(err)); }
        finally { setBusy(false); }
    }
    async function logout() {
        setBusy(true); setError('');
        try { await axios.post('/api/auth/logout', {}); setUser(null); setPassword(''); setConfirmation(''); }
        catch (err) { setError(errorMessage(err)); }
        finally { setBusy(false); }
    }
    function toggleMode() {
        setRegister(!register);
        setError('');
        setPassword('');
        setConfirmation('');
    }

    if (loading) return <AuthBoot />;
    if (unavailable) return <AuthBoot error={error} retry={() => void loadUser()} />;
    if (user) return (
        <AuthSessionContext.Provider value={{ user, busy, logout }}><div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-50">
            {error && <p className="px-5 py-2 text-red-600" role="alert">{error}</p>}
            <main key={user.id} className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">{children}</main>
        </div></AuthSessionContext.Provider>
    );

    return (
        <main className="auth-shell">
            <aside className="auth-rail">
                <Brand />
                <div className="auth-rail-center">
                    <div className="auth-rail-kicker">STUDY WORKSPACE</div>
                    <div className="auth-rail-number">01</div>
                    <div className="auth-rail-line" aria-hidden="true" />
                    <p className="auth-rail-copy">安静地<br />处理今天的<br /><span>问题。</span></p>
                </div>
                <div className="auth-rail-foot">
                    <div className="auth-mini-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
                    <div className="auth-rail-meta">
                        <span>POSTGRAD / 2026</span>
                        <span>v. 01</span>
                    </div>
                </div>
            </aside>

            <section className="auth-stage">
                <header className="auth-topbar">
                    <div className="auth-topbar-left">
                        <Brand className="auth-mobile-brand" />
                        <div className="auth-crumb">
                            <span>工作台</span><i aria-hidden="true" /><b>{register ? '创建账号' : '登录'}</b>
                        </div>
                    </div>
                    <p className="auth-topbar-note">登录后进入你的学习档案</p>
                </header>

                <div className="auth-layout">
                    <div className="auth-intro">
                        <div className="auth-eyebrow"><i aria-hidden="true" /><span>STUDY WORKSPACE · 2026</span></div>
                        <p className="auth-intro-statement">把每一天，<br />变成<span className="auth-accent">进度</span>。</p>
                        <p className="auth-lead">一个安静、清醒的备考工作台。问答、计划与复盘彼此衔接，让复习的每一步都有迹可循。</p>

                        <div className="auth-motif">
                            <svg viewBox="0 0 430 122" fill="none" aria-hidden="true" focusable="false">
                                <g stroke="#DCE6E8" strokeWidth="1">
                                    <path d="M0 20H430M0 52H430M0 84H430M0 116H430" strokeDasharray="2 7" />
                                </g>
                                <path d="M0 96C38 94 54 76 88 78C122 80 138 94 170 88C202 82 214 56 248 58C282 60 296 72 328 62C360 52 382 34 430 30V122H0Z" fill="#27645F" fillOpacity=".07" />
                                <path d="M0 96C38 94 54 76 88 78C122 80 138 94 170 88C202 82 214 56 248 58C282 60 296 72 328 62C360 52 382 34 430 30" stroke="#27645F" strokeWidth="2" strokeLinecap="round" />
                                <g fill="#FFFFFF" stroke="#27645F" strokeWidth="1.6">
                                    <circle cx="88" cy="78" r="3.6" />
                                    <circle cx="170" cy="88" r="3.6" />
                                    <circle cx="248" cy="58" r="3.6" />
                                    <circle cx="328" cy="62" r="3.6" />
                                </g>
                                <circle cx="430" cy="30" r="7" fill="#27645F" fillOpacity=".10" />
                                <circle cx="430" cy="30" r="3.8" fill="#27645F" />
                                <g fontFamily="Georgia, serif" fontSize="8" fill="#9AA8B1" letterSpacing="1.2">
                                    <text x="0" y="8">PLAN</text>
                                    <text x="196" y="8">ASK</text>
                                    <text x="384" y="8">REVIEW</text>
                                </g>
                            </svg>
                            <div className="auth-legend">
                                <span><i aria-hidden="true" />计划</span>
                                <span><i aria-hidden="true" />答疑</span>
                                <span><i aria-hidden="true" />复盘</span>
                            </div>
                        </div>
                    </div>

                    <section className="auth-card" aria-labelledby="auth-title">
                        <div className="auth-card-top">
                            <div className="auth-card-kicker"><i aria-hidden="true" />账号登录</div>
                            <span className="auth-card-step">{register ? 'ACCOUNT / 02' : 'ACCOUNT / 01'}</span>
                        </div>

                        <h1 id="auth-title">{register ? '创建学习账号' : '欢迎回来'}</h1>
                        <p className="auth-card-sub">{register ? '建立你的备考工作台。' : '继续你的备考工作台。'}</p>

                        <form className="auth-form" onSubmit={submit} aria-busy={busy}>
                            <div className="auth-field">
                                <div className="auth-field-label">
                                    <label htmlFor="auth-username">用户名</label><span>USERNAME</span>
                                </div>
                                <input
                                    id="auth-username"
                                    required
                                    autoFocus
                                    autoComplete="username"
                                    pattern="[A-Za-z0-9_]{3,24}"
                                    minLength={3}
                                    maxLength={24}
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    disabled={busy}
                                    aria-describedby="auth-username-help"
                                />
                                <p id="auth-username-help" className="auth-hint">3～24 位字母、数字或下划线，大小写不区分。</p>
                            </div>

                            <div className="auth-field">
                                <div className="auth-field-label">
                                    <label htmlFor="auth-password">密码</label><span>PASSWORD</span>
                                </div>
                                <input
                                    id="auth-password"
                                    required
                                    type="password"
                                    autoComplete={register ? 'new-password' : 'current-password'}
                                    minLength={8}
                                    maxLength={128}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    disabled={busy}
                                />
                            </div>

                            {register && (
                                <div className="auth-field">
                                    <div className="auth-field-label">
                                        <label htmlFor="auth-confirmation">确认密码</label><span>CONFIRM</span>
                                    </div>
                                    <input
                                        id="auth-confirmation"
                                        required
                                        type="password"
                                        autoComplete="new-password"
                                        minLength={8}
                                        maxLength={128}
                                        value={confirmation}
                                        onChange={(e) => setConfirmation(e.target.value)}
                                        disabled={busy}
                                    />
                                </div>
                            )}

                            {error && <p role="alert" className="auth-alert">{error}</p>}

                            <button disabled={busy} className="auth-submit" type="submit">
                                {busy ? '正在处理…' : register ? '注册并登录' : '登录'}
                                <svg viewBox="0 0 18 18" fill="none" stroke="#FFFFFF" strokeWidth="1.5" aria-hidden="true">
                                    <path d="M2 9h13M11 5l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                            </button>
                        </form>

                        <button disabled={busy} onClick={toggleMode} className="auth-switch" type="button">
                            {register ? '已有账号？' : '没有账号？'}<span>{register ? '去登录' : '创建学习账号'}</span>
                        </button>

                        <div className="auth-card-divider" />
                        <div className="auth-card-foot">
                            <span><i aria-hidden="true" />学习档案将与此账号关联</span>
                            <span>SESSION 01</span>
                        </div>
                    </section>
                </div>

                <footer className="auth-footer">
                    <span>GRADUATE EXAM STUDY ASSISTANT</span>
                    <span>问题及必要的对话内容会发送给云端模型服务商，请勿填写敏感信息。</span>
                </footer>
            </section>
        </main>
    );
}
