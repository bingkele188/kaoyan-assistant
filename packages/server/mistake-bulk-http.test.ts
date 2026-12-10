import { expect, test } from 'bun:test';
import { request } from 'node:http';
import { openDatabase } from './database/database';
import { createApp } from './app';

test('bulk mistake endpoint requires a session, same-origin request and valid owned IDs', async () => {
    const db = openDatabase(':memory:');
    const server = createApp(db, { origin: 'http://study.local' }).listen(0, '127.0.0.1');
    try {
        await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing port');
        const port = address.port;
        function post(path: string, body: unknown, cookie = '', origin = 'http://study.local') {
            return new Promise<{ status: number; cookie: string; body: string }>((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: origin } }, (res) => {
                    let text = ''; res.setEncoding('utf8'); res.on('data', (part) => { text += part; });
                    res.on('end', () => resolve({ status: res.statusCode!, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] || '', body: text }));
                });
                req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('Test timeout'))); req.end(JSON.stringify(body));
            });
        }
        const path = '/api/mistakes/bulk-delete';
        expect((await post(path, { ids: [crypto.randomUUID()] })).status).toBe(401);
        const alice = await post('/api/auth/register', { username: 'bulk_alice', password: 'test-password-123' });
        const bob = await post('/api/auth/register', { username: 'bulk_bob', password: 'test-password-123' });
        expect(alice.status).toBe(201); expect(bob.status).toBe(201);
        const content = { title: '练习题', subject: '数学一', question: '求极限', answer: '解析', notes: '', status: '未掌握' };
        async function create(cookie: string) {
            const result = await post('/api/mistakes', { mistake: content, requestId: crypto.randomUUID() }, cookie);
            expect(result.status).toBe(201); return JSON.parse(result.body).mistake.id as string;
        }
        const one = await create(alice.cookie), two = await create(alice.cookie), other = await create(bob.cookie);
        for (const body of [{ ids: [] }, { ids: ['bad'] }, { ids: [one, one] }, { ids: [one], userId: 'bob' }, { ids: Array.from({ length: 101 }, () => crypto.randomUUID()) }]) {
            expect((await post(path, body, alice.cookie)).status).toBe(400);
        }
        expect((await post(path, { ids: [one] }, alice.cookie, 'http://evil.local')).status).toBe(403);
        expect((await post(path, { ids: [one, other] }, alice.cookie)).status).toBe(404);
        expect((await post(path, { ids: [one, crypto.randomUUID()] }, alice.cookie)).status).toBe(404);
        expect(db.query('SELECT COUNT(*) AS count FROM mistakes').get()).toEqual({ count: 3 });
        const deleted = await post(path, { ids: [one, two] }, alice.cookie);
        expect(deleted.status).toBe(200); expect(JSON.parse(deleted.body)).toEqual({ deleted: 2 });
        expect(db.query('SELECT id FROM mistakes').all()).toEqual([{ id: other }]);
        expect((await post(path, { ids: [other] }, alice.cookie)).status).toBe(404);
        expect((await post(path, { ids: [other] }, bob.cookie)).status).toBe(200);
    } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); db.close(); }
});
