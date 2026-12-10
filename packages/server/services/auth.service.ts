import type { Database } from 'bun:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../errors/app-error';

const credentials = z.object({
    username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,24}$/, '用户名需为 3～24 位字母、数字或下划线。'),
    password: z.string().min(8, '密码至少 8 个字符。').max(128, '密码最多 128 个字符。'),
});
export type User = { id: string; username: string };
type UserRow = User & { password_hash: string };
export const SESSION_AGE = 7 * 24 * 60 * 60 * 1000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function createAuthService(db: Database, now = Date.now) {
    // Verify a real hash even when the username does not exist.
    const dummyHash = Bun.password.hash('invalid-account-dummy-password', { algorithm: 'argon2id' });
    function limit(bucket: string, maximum: number) {
        const time = now();
        db.query('DELETE FROM auth_limits WHERE expires_at <= ?').run(time);
        db.query(`INSERT INTO auth_limits (bucket, attempts, expires_at) VALUES (?, 1, ?)
            ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1`).run(bucket, time + 15 * 60_000);
        const row = db.query<{ attempts: number }, [string]>('SELECT attempts FROM auth_limits WHERE bucket = ?').get(bucket)!;
        if (row.attempts > maximum) throw new AppError(429, 'AUTH_RATE_LIMITED', '操作过于频繁，请在 15 分钟后重试。');
    }
    return {
        async authenticate(body: unknown, mode: 'register' | 'login', ip: string) {
            limit(`ip:${digest(ip)}`, 30);
            const result = credentials.safeParse(body);
            if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', result.error.issues[0]?.message || '输入不正确。');
            const { username, password } = result.data;
            limit(`account:${digest(username.toLowerCase())}`, 15);
            let user = db.query<UserRow, [string]>('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
            if (mode === 'register') {
                if (user) throw new AppError(409, 'USERNAME_TAKEN', '该用户名已被使用。');
                const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
                user = { id: crypto.randomUUID(), username, password_hash: hash };
                try {
                    db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user.id, username, hash, now());
                } catch (error) {
                    if (db.query('SELECT id FROM users WHERE username = ?').get(username)) throw new AppError(409, 'USERNAME_TAKEN', '该用户名已被使用。');
                    throw error;
                }
            } else {
                const valid = await Bun.password.verify(password, user?.password_hash ?? await dummyHash);
                if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', '用户名或密码不正确。');
            }
            const token = randomBytes(32).toString('hex');
            const time = now();
            db.query('DELETE FROM sessions WHERE expires_at <= ?').run(time);
            db.query('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(digest(token), user.id, time + SESSION_AGE, time);
            return { user: { id: user.id, username: user.username }, token };
        },
        current(token?: string): User | null {
            if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
            return db.query<User, [string, number]>(`SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id
                WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).get(digest(token), now());
        },
        logout(token?: string) {
            if (token) db.query('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
        },
    };
}
