import { expect, test } from 'bun:test';
import { request } from 'node:http';
import { openDatabase } from './database/database';
import { createApp } from './app';

test('HTTP registration, login persistence, logout, origin checks and protected chat', async () => {
    const db = openDatabase(':memory:');
    const app = createApp(db, { origin: 'http://study.local' });
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing test port');
        const port = address.port;
        function send(path: string, method = 'GET', body?: unknown, cookie = '', origin = 'http://study.local') {
            return new Promise<{ status: number; cookie: string; body: string }>((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port, path, method, headers: {
                    'Content-Type': 'application/json', Cookie: cookie, Origin: origin,
                } }, (res) => {
                    let text = '';
                    res.setEncoding('utf8');
                    res.on('data', (part) => { text += part; });
                    res.on('end', () => resolve({ status: res.statusCode!, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] || '', body: text }));
                });
                req.on('error', reject);
                req.setTimeout(5000, () => req.destroy(new Error('HTTP test timeout')));
                req.end(body === undefined ? undefined : JSON.stringify(body));
            });
        }
        expect((await send('/api/chat', 'POST', {})).status).toBe(401);
        expect((await send('/api/auth/me')).status).toBe(401);
        const credentials = { username: 'http_student', password: 'test-password-123' };
        expect((await send('/api/auth/register', 'POST', credentials, '', 'http://evil.local')).status).toBe(403);
        const registered = await send('/api/auth/register', 'POST', credentials);
        expect(registered.status).toBe(201);
        expect(registered.cookie).toStartWith('kaoyan_session=');
        expect((await send('/api/auth/me', 'GET', undefined, registered.cookie)).status).toBe(200);
        const login = await send('/api/auth/login', 'POST', credentials, registered.cookie);
        expect(login.status).toBe(200);
        expect(login.cookie).not.toBe(registered.cookie);
        expect((await send('/api/auth/me', 'GET', undefined, registered.cookie)).status).toBe(401);
        expect((await send('/api/auth/me', 'GET', undefined, login.cookie)).status).toBe(200);
        const created = await send('/api/conversations', 'POST', {}, login.cookie);
        expect(created.status).toBe(201);
        const id = JSON.parse(created.body).conversation.id;
        expect((await send(`/api/conversations/${id}/messages`, 'GET', undefined, login.cookie)).status).toBe(200);
        expect((await send(`/api/conversations/${id}/messages`)).status).toBe(401);
        expect((await send(`/api/conversations/${id}/messages`, 'POST', { prompt: ' ', requestId: crypto.randomUUID() }, login.cookie)).status).toBe(400);
        const other = await send('/api/auth/register', 'POST', { ...credentials, username: 'http_student_two' });
        expect((await send(`/api/conversations/${id}/messages`, 'GET', undefined, other.cookie)).status).toBe(404);
        expect((await send(`/api/conversations/${id}`, 'DELETE', {}, other.cookie)).status).toBe(404);
        expect((await send(`/api/conversations/${id}`, 'PATCH', { title: '已重命名' }, login.cookie)).status).toBe(200);
        expect((await send(`/api/conversations/${id}`, 'DELETE', {}, login.cookie)).status).toBe(204);
        expect((await send('/api/auth/logout', 'POST', {}, login.cookie)).status).toBe(204);
        expect((await send('/api/auth/me', 'GET', undefined, login.cookie)).status).toBe(401);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        db.close();
    }
});
