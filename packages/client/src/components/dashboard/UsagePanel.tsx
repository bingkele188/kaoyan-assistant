import { useEffect, useState } from 'react';
import axios from 'axios';

type Usage = { day: string; used: number; completed: number; failed: number; cancelled: number; active: number; limit: number; remaining: number; reportedCalls: number; promptTokens: number; completionTokens: number; totalTokens: number; mock: boolean; recognitionUsed: number; answerUsed: number };
export default function UsagePanel() {
    const [usage, setUsage] = useState<Usage | null>(null);
    const [error, setError] = useState(false);
    const [version, setVersion] = useState(0);
    useEffect(() => {
        const abort = new AbortController();
        void axios.get<Usage>('/api/usage', { signal: abort.signal }).then(({ data }) => { if (!abort.signal.aborted) { setUsage(data); setError(false); } }).catch(() => { if (!abort.signal.aborted) setError(true); });
        const refresh = () => setVersion((value) => value + 1);
        const timer = window.setInterval(refresh, 30000);
        window.addEventListener('focus', refresh);
        window.addEventListener('model-usage-changed', refresh);
        return () => { abort.abort(); window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('model-usage-changed', refresh); };
    }, [version]);
    return <details className="relative shrink-0 text-xs">
        <summary className="cursor-pointer select-none rounded-lg border bg-white px-2 py-1.5 text-slate-500">{error ? '额度查询失败' : !usage ? '查询额度…' : usage.mock ? '模拟模式' : `今日剩余 ${usage.remaining} 次`}</summary>
        <div className="absolute top-full right-0 z-40 mt-2 w-64 max-w-[85vw] space-y-2 rounded-xl border bg-white p-4 shadow-lg">
            <p className="font-semibold text-slate-800">AI 使用统计</p>
            {error ? <p className="text-red-600">加载失败，请刷新查询。</p> : usage && <>
                <p>{usage.day} · 北京时间零点重置</p>
                {usage.mock && <p className="text-amber-700">文字问答为模拟模式，不占用额度；识别服务独立配置，真实识别仍计次。</p>}
                <p>已使用 {usage.used} / {usage.limit} 次 · 剩余 {usage.remaining} 次</p>
                <p>图片识别 {usage.recognitionUsed ?? 0} · 问答与计划 {usage.answerUsed ?? usage.used}</p>
                <p>完成 {usage.completed} · 失败 {usage.failed} · 取消 {usage.cancelled} · 处理中 {usage.active}</p>
                <p>已报告 Token：{usage.totalTokens.toLocaleString()}</p>
                <p>输入 {usage.promptTokens.toLocaleString()} · 输出 {usage.completionTokens.toLocaleString()}</p>
                <p className="leading-relaxed text-slate-400">图片识别、问答与计划共用额度，识别和解答分别计次。已发起的失败、取消请求也计次。Token 仅统计模型实际报告的数据（{usage.reportedCalls} 次），不代表账单金额。</p>
            </>}
            <button onClick={() => setVersion((value) => value + 1)} className="text-blue-600">刷新统计</button>
        </div>
    </details>;
}
