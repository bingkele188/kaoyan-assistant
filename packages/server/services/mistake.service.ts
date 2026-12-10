import { z } from 'zod';
import type { Database } from 'bun:sqlite';
import { AppError } from '../errors/app-error';
import { followsPrevious, questionDomain } from './question-context';

export const mistakeSchema = z.object({ title: z.string().trim().min(1).max(120), subject: z.string().trim().min(1).max(80), question: z.string().trim().min(1).max(20000), answer: z.string().max(60000), notes: z.string().max(5000), status: z.enum(['未掌握', '复习中', '已掌握']) });
export const mistakeIdsSchema = z.array(z.uuid()).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, '错题 ID 不能重复');
type Content = z.infer<typeof mistakeSchema>;
type Row = { id: string; source_key: string; data: string; created_at: number; last_reviewed_at: number | null; review_count: number };
const decode = (row: Row) => ({ id: row.id, ...mistakeSchema.parse(JSON.parse(row.data)), createdAt: row.created_at, lastReviewedAt: row.last_reviewed_at, reviewCount: row.review_count });

export function createMistakeService(db: Database) {
    function snapshot(user: string, conversation: string, requestId: string) {
        const turn = db.query<{ seq: number; prompt: string; answer: string | null; status: string }, [string, string, string]>(`SELECT t.seq, t.prompt, t.answer, t.status FROM chat_turns t JOIN conversations c ON c.id = t.conversation_id WHERE c.user_id = ? AND c.id = ? AND t.request_id = ?`).get(user, conversation, requestId);
        if (!turn || turn.status !== 'completed' || !turn.answer) return null;
        const previous = db.query<{ seq: number; prompt: string; answer: string }, [string, number]>("SELECT seq, prompt, answer FROM chat_turns WHERE conversation_id = ? AND seq < ? AND status = 'completed' ORDER BY seq DESC LIMIT 20").all(conversation, turn.seq);
        const relevant: typeof previous = [];
        let rootSeq = turn.seq;
        let current = turn.prompt;
        let domain = questionDomain(current);
        for (const item of previous) {
            if (db.query('SELECT turn_seq FROM photo_turn_sources WHERE turn_seq = ?').get(rootSeq)) break;
            if (!followsPrevious(current)) break;
            const precedingDomain = questionDomain(item.prompt);
            if (domain && precedingDomain && domain !== precedingDomain) break;
            relevant.push(item);
            rootSeq = item.seq;
            domain ||= precedingDomain;
            current = item.prompt;
        }
        const selectedTurn = turn;
        function build(items: typeof previous) {
        const parts: string[] = [];
        let budget = 18000 - selectedTurn.prompt.length;
        for (const item of items) {
            const part = `提问：${item.prompt}\n\n回答：${item.answer}`;
            if (part.length > budget) break;
            budget -= part.length; parts.unshift(part);
        }
        const omitted = parts.length < items.length || items.length === 20;
        const question = parts.length ? `## 当前题目与追问\n\n${selectedTurn.prompt}\n\n## 前文条件与推导（按时间顺序）\n\n${omitted ? '较早内容因长度限制未收录，请核对条件。\n\n' : ''}${parts.join('\n\n---\n\n')}` : selectedTurn.prompt;
        return { question, title: Array.from(parts.length ? `${items[parts.length - 1]!.prompt} → ${selectedTurn.prompt}` : selectedTurn.prompt).slice(0, 110).join('') };
        }
        const corrected = build(relevant);
        const photo = db.query<{ image_id: string; recognition_id: string }, [number]>('SELECT image_id, recognition_id FROM photo_turn_sources WHERE turn_seq = ?').get(rootSeq);
        return { ...turn, photo, question: corrected.question, title: Array.from(turn.prompt).slice(0, 110).join(''), legacy: build(previous) };
    }
    function hydrate(user: string, row: Row) {
        const entry = decode(row);
        const source = row.source_key?.split(':');
        if (source?.[0] === 'chat') {
            const saved = snapshot(user, source[1]!, source[2]!);
            // Repair legacy short snapshots only; preserve user-edited questions.
            if (saved && (entry.question === saved.prompt || entry.question === saved.legacy.question) && (entry.question !== saved.question || entry.title === saved.legacy.title)) {
                entry.question = saved.question;
                if (entry.title === saved.legacy.title || entry.title === Array.from(saved.prompt).slice(0, 50).join('')) entry.title = saved.title;
                db.query('UPDATE mistakes SET data = ? WHERE user_id = ? AND id = ?').run(JSON.stringify(mistakeSchema.parse(entry)), user, row.id);
            }
        }
        const photo = db.query<{ image_id: string }, [string]>('SELECT image_id FROM mistake_photo_sources WHERE mistake_id = ?').get(row.id);
        return { ...entry, ...(photo ? { sourceImageUrl: `/api/images/${photo.image_id}` } : {}) };
    }
    function get(user: string, id: string) {
        const row = db.query<Row, [string, string]>('SELECT * FROM mistakes WHERE user_id = ? AND id = ?').get(user, id);
        if (!row) throw new AppError(404, 'MISTAKE_NOT_FOUND', '错题不存在或无权访问。');
        return hydrate(user, row);
    }
    function validate(input: unknown): Content {
        const parsed = mistakeSchema.safeParse(input);
        if (!parsed.success) throw new AppError(400, 'INVALID_MISTAKE', '请填写标题、科目和题目，并检查内容长度。');
        return parsed.data;
    }
    function save(user: string, source: string, input: unknown) {
        const content = validate(input);
        return db.transaction(() => {
            const existing = db.query<{ id: string }, [string, string]>('SELECT id FROM mistakes WHERE user_id = ? AND source_key = ?').get(user, source);
            if (existing) return get(user, existing.id);
            const id = crypto.randomUUID();
            db.query('INSERT INTO mistakes (id, user_id, source_key, data, created_at) VALUES (?, ?, ?, ?, ?)').run(id, user, source, JSON.stringify(content), Date.now());
            return get(user, id);
        })();
    }
    return {
        get,
        create(user: string, input: unknown, requestId: string) { return save(user, `manual:${requestId}`, input); },
        collect(user: string, conversation: string, requestId: string, subject: string) {
            const turn = db.query<{ prompt: string; answer: string | null; status: string }, [string, string, string]>(`SELECT t.prompt, t.answer, t.status FROM chat_turns t JOIN conversations c ON c.id = t.conversation_id WHERE c.user_id = ? AND c.id = ? AND t.request_id = ?`).get(user, conversation, requestId);
            if (!turn) throw new AppError(404, 'MESSAGE_NOT_FOUND', '来源问答不存在或无权访问。');
            if (turn.status !== 'completed' || !turn.answer) throw new AppError(409, 'MESSAGE_INCOMPLETE', '只能收藏已完成的回答。');
            const complete = snapshot(user, conversation, requestId)!;
            return db.transaction(() => {
                const entry = save(user, `chat:${conversation}:${requestId}`, { title: complete.title, subject, question: complete.question, answer: turn.answer, notes: '', status: '未掌握' });
                if (complete.photo) db.query('INSERT OR IGNORE INTO mistake_photo_sources VALUES (?,?,?)').run(entry.id, complete.photo.image_id, complete.photo.recognition_id);
                return get(user, entry.id);
            })();
        },
        list(user: string, subject = '', status = '', offset = 0, q = '') {
            const rows = db.query<Row, [string, string, string, string, string, string, string, number]>(`SELECT * FROM mistakes WHERE user_id = ? AND (? = '' OR json_extract(data, '$.subject') = ?) AND (? = '' OR json_extract(data, '$.status') = ?) AND (? = '' OR instr(lower(json_extract(data, '$.title') || ' ' || json_extract(data, '$.question') || ' ' || json_extract(data, '$.answer') || ' ' || json_extract(data, '$.notes')), lower(?)) > 0) ORDER BY created_at DESC, id DESC LIMIT 21 OFFSET ?`).all(user, subject, subject, status, status, q, q, offset);
            const subjects = db.query<{ subject: string }, [string]>("SELECT DISTINCT json_extract(data, '$.subject') AS subject FROM mistakes WHERE user_id = ? ORDER BY subject").all(user).map((row) => row.subject);
            const stats = db.query<{ total: number; mastered: number; pending: number }, [string]>("SELECT COUNT(*) AS total, COALESCE(SUM(json_extract(data, '$.status') = '已掌握'),0) AS mastered, COALESCE(SUM(json_extract(data, '$.status') != '已掌握'),0) AS pending FROM mistakes WHERE user_id = ?").get(user)!;
            return { mistakes: rows.slice(0, 20).map((row) => hydrate(user, row)), hasMore: rows.length > 20, subjects, stats };
        },
        update(user: string, id: string, input: unknown) { get(user, id); const data = validate(input); db.query('UPDATE mistakes SET data = ? WHERE user_id = ? AND id = ?').run(JSON.stringify(data), user, id); return get(user, id); },
        review(user: string, id: string) { get(user, id); db.query('UPDATE mistakes SET last_reviewed_at = ?, review_count = review_count + 1 WHERE user_id = ? AND id = ?').run(Date.now(), user, id); return get(user, id); },
        remove(user: string, id: string) { get(user, id); db.query('DELETE FROM mistakes WHERE user_id = ? AND id = ?').run(user, id); },
        removeMany(user: string, input: unknown) {
            const parsed = mistakeIdsSchema.safeParse(input);
            if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', '请选择1～100道不同的有效错题。');
            const ids = parsed.data;
            const placeholders = ids.map(() => '?').join(',');
            return db.transaction(() => {
                const row = db.query<{ count: number }, string[]>(`SELECT COUNT(*) AS count FROM mistakes WHERE user_id = ? AND id IN (${placeholders})`).get(user, ...ids)!;
                if (row.count !== ids.length) throw new AppError(404, 'MISTAKE_NOT_FOUND', '部分错题不存在或无权访问，本次未删除任何错题，请刷新列表后重试。');
                const result = db.query(`DELETE FROM mistakes WHERE user_id = ? AND id IN (${placeholders})`).run(user, ...ids);
                return { deleted: result.changes };
            })();
        },
    };
}
