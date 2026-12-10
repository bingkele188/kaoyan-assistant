import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../database/database';
import { createAuthService, SESSION_AGE } from './auth.service';
import { requireAuth, sameOrigin, sessionCookie } from '../middleware/auth';
import type { Request, Response } from 'express';

const account = { username: 'student_a', password: 'correct-password-123' };

test('persists hashed accounts and sessions across database reopening, logout revokes session', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kaoyan-auth-'));
    let db = openDatabase(join(directory, 'auth.db'));
    try {
        const auth = createAuthService(db);
        const result = await auth.authenticate(account, 'register', 'ip1');
        expect(result.user.username).toBe(account.username);
        expect(result.user).not.toHaveProperty('password_hash');
        const stored = db.query<{ password_hash: string }, []>('SELECT password_hash FROM users').get()!;
        expect(stored.password_hash).toStartWith('$argon2id$');
        expect(stored.password_hash).not.toBe(account.password);
        expect(db.query('SELECT * FROM sessions WHERE token_hash = ?').get(result.token)).toBeNull();
        db.close(); db = openDatabase(join(directory, 'auth.db'));
        const reopened = createAuthService(db);
        expect(reopened.current(result.token)).toEqual(result.user);
        const login = await reopened.authenticate({ ...account, username: 'STUDENT_A' }, 'login', 'ip1');
        expect(login.user.id).toBe(result.user.id);
        expect(login.token).not.toBe(result.token);
        reopened.logout(login.token);
        expect(reopened.current(login.token)).toBeNull();
        expect(reopened.current(result.token)).toEqual(result.user);
    } finally {
        db.close(); rmSync(directory, { recursive: true, force: true });
    }
});

test('rejects duplicate names, wrong credentials, invalid inputs and expired sessions', async () => {
    const db = openDatabase(':memory:');
    let time = 1000;
    const auth = createAuthService(db, () => time);
    try {
        const a = await auth.authenticate(account, 'register', 'ip1');
        const b = await auth.authenticate({ ...account, username: 'student_b' }, 'register', 'ip2');
        expect(auth.current(a.token)?.id).not.toBe(auth.current(b.token)?.id);
        await expect(auth.authenticate({ ...account, username: 'STUDENT_A' }, 'register', 'ip1')).rejects.toMatchObject({ code: 'USERNAME_TAKEN' });
        await expect(auth.authenticate({ ...account, password: 'wrong-password' }, 'login', 'ip1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
        await expect(auth.authenticate({ ...account, username: 'unknown_user' }, 'login', 'ip1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
        await expect(auth.authenticate({ username: 'ab', password: 'short' }, 'register', 'ip1')).rejects.toMatchObject({ status: 400 });
        expect(auth.current('forged-token')).toBeNull();
        expect(auth.current()).toBeNull();
        time += SESSION_AGE;
        expect(auth.current(a.token)).toBeNull();
    } finally { db.close(); }
});

test('throttles invalid credentials persistently and permits requests after the window', async () => {
    const db = openDatabase(':memory:');
    let time = 0;
    const auth = createAuthService(db, () => time);
    try {
        for (let i = 0; i < 30; i++) await expect(auth.authenticate({}, 'login', 'ip')).rejects.toMatchObject({ status: 400 });
        await expect(auth.authenticate({}, 'login', 'ip')).rejects.toMatchObject({ status: 429 });
        time += 15 * 60_000;
        await expect(auth.authenticate({}, 'login', 'ip')).rejects.toMatchObject({ status: 400 });
    } finally { db.close(); }
});

test('session middleware isolates identities and denies unauthenticated requests', async () => {
    const db = openDatabase(':memory:');
    const auth = createAuthService(db);
    try {
        const a = await auth.authenticate(account, 'register', 'ip1');
        const b = await auth.authenticate({ ...account, username: 'student_b' }, 'register', 'ip2');
        for (const result of [a, b]) {
            const res = { locals: {} } as Response;
            let error: unknown;
            requireAuth(auth)({ headers: { cookie: `other=1; kaoyan_session=${result.token}` } } as Request, res, (err) => { error = err; });
            expect(error).toBeUndefined();
            expect(res.locals.user).toEqual(result.user);
        }
        let error: unknown;
        requireAuth(auth)({ headers: {} } as Request, { locals: {} } as Response, (err) => { error = err; });
        expect(error).toMatchObject({ status: 401 });
    } finally { db.close(); }
});

test('cookies and origin middleware protect browser sessions', () => {
    expect(sessionCookie('token', true)).toContain('HttpOnly; SameSite=Lax');
    expect(sessionCookie('token', true)).toContain('; Secure');
    expect(sessionCookie('', false)).toContain('Max-Age=0');
    function check(origin: string, contentType = 'application/json', site = 'same-origin') {
        let error: unknown;
        sameOrigin('https://study.example.com')({ method: 'POST', get: (name: string) => ({ origin, 'sec-fetch-site': site }[name]), is: (type: string) => type === contentType } as unknown as Request, {} as Response, (err) => { error = err; });
        return error;
    }
    expect(check('https://study.example.com')).toBeUndefined();
    expect(check('https://evil.example.com')).toMatchObject({ status: 403 });
    expect(check('https://study.example.com', 'text/plain')).toMatchObject({ status: 415 });
    expect(check('https://study.example.com', 'application/json', 'cross-site')).toMatchObject({ status: 403 });
});
