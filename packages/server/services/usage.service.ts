import type { Database } from 'bun:sqlite';
import type { LlmProvider, LlmUsage } from '../providers/llm.types';
import { AppError } from '../errors/app-error';
import { studyCalendar } from './dashboard.service';

export function createUsageService(db: Database, options: { limit: number; concurrent: number; timeoutMs: number; mock: boolean }, clock = Date.now) {
    function expire() { db.query("UPDATE model_usage SET status = 'failed' WHERE status = 'pending' AND expires_at <= ?").run(clock()); }
    function summary(user: string) {
        expire();
        const day = studyCalendar(clock()).today;
        const stats = db.query<{ used: number; completed: number; failed: number; cancelled: number; reportedCalls: number; promptTokens: number; completionTokens: number; totalTokens: number }, [string, string]>(`SELECT COUNT(*) AS used,
            COALESCE(SUM(status = 'completed'),0) AS completed, COALESCE(SUM(status = 'failed'),0) AS failed, COALESCE(SUM(status = 'cancelled'),0) AS cancelled,
            COALESCE(SUM(total_tokens IS NOT NULL),0) AS reportedCalls,
            COALESCE(SUM(prompt_tokens),0) AS promptTokens, COALESCE(SUM(completion_tokens),0) AS completionTokens, COALESCE(SUM(total_tokens),0) AS totalTokens
            FROM model_usage WHERE user_id = ? AND day = ?`).get(user, day)!;
        const active = db.query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM model_usage WHERE user_id = ? AND status = 'pending'").get(user)!.count;
        const recognitionUsed = db.query<{ n: number }, [string, string]>("SELECT COUNT(*) AS n FROM model_usage WHERE user_id = ? AND day = ? AND operation = 'recognition'").get(user, day)!.n;
        return { ...stats, recognitionUsed, answerUsed: stats.used - recognitionUsed, day, active, limit: options.limit, remaining: Math.max(0, options.limit - stats.used), mock: options.mock, resetsAt: `${new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)}T00:00:00+08:00` };
    }
    function reserve(user: string, operation = 'answer') {
        return db.transaction(() => {
            const stats = summary(user);
            if (stats.used >= options.limit) throw new AppError(429, 'DAILY_LIMIT_EXCEEDED', '今日 AI 使用次数已达上限，请明天再试。');
            if (stats.active) throw new AppError(429, 'USER_MODEL_BUSY', '你有一个 AI 请求正在处理，请完成或停止后再试。');
            const global = db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM model_usage WHERE status = 'pending'").get()!.count;
            if (global >= options.concurrent) throw new AppError(503, 'MODEL_BUSY', '学习助手正在处理其他请求，请稍后再试。');
            const id = crypto.randomUUID(); const time = clock();
            db.query("INSERT INTO model_usage (id,user_id,day,status,created_at,expires_at,operation) VALUES (?,?,?,'pending',?,?,?)").run(id, user, stats.day, time, time + options.timeoutMs + 10000, operation);
            return id;
        })();
    }
    function finish(id: string, status: string, usage?: LlmUsage) {
        const token = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? value! : null;
        const total = usage?.totalTokens ?? (usage?.promptTokens !== undefined && usage?.completionTokens !== undefined ? usage.promptTokens + usage.completionTokens : undefined);
        db.query("UPDATE model_usage SET status = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ? WHERE id = ? AND status = 'pending'").run(status, token(usage?.promptTokens), token(usage?.completionTokens), token(total), id);
    }
    return {
        summary,
        async recognize<T extends { usage?: LlmUsage }>(user: string, task: () => Promise<T>, mock: boolean, signal?: AbortSignal) {
            signal?.throwIfAborted();
            if (mock) return task();
            const id = reserve(user, 'recognition');
            try { const result = await task(); finish(id, 'completed', result.usage); return result; }
            catch (error) { finish(id, signal?.aborted ? 'cancelled' : 'failed'); throw error; }
        },
        wrap(user: string, provider: LlmProvider): LlmProvider {
            if (options.mock) return provider;
            return {
                async chat(messages, request) {
                    request?.signal?.throwIfAborted();
                    const id = reserve(user);
                    try { const result = await provider.chat(messages, request); finish(id, 'completed', result.usage); return result; }
                    catch (error) { finish(id, request?.signal?.aborted ? 'cancelled' : 'failed'); throw error; }
                },
                async *stream(messages, request) {
                    request?.signal?.throwIfAborted();
                    const id = reserve(user);
                    let completed = false; let usage: LlmUsage | undefined;
                    try {
                        for await (const event of provider.stream(messages, request)) {
                            if (event.type === 'error') throw new AppError(502, 'LLM_UPSTREAM', '模型生成失败，请稍后重试。');
                            if (event.type === 'done') { completed = true; usage = event.usage; }
                            yield event;
                        }
                        if (!completed) throw new AppError(502, 'LLM_INCOMPLETE', '模型回答中断，请重试。');
                    } finally { finish(id, completed ? 'completed' : request?.signal?.aborted ? 'cancelled' : 'failed', usage); }
                },
            };
        },
    };
}
