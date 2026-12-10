import { expect, test } from 'bun:test';
import { request } from 'node:http';
import { openDatabase } from './database/database';
import { createApp } from './app';

test('library HTTP requires sessions, validates filters, protects mutations and keeps per-user favorites across login', async () => {
    const db = openDatabase(':memory:');
    const server = createApp(db, { origin: 'http://study.local' }).listen(0, '127.0.0.1');
    try {
        await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing port');
        const port = address.port;
        function send(path: string, method = 'GET', cookie = '', body?: unknown, origin = 'http://study.local') {
            return new Promise<{ status: number; cookie: string; text: string }>((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port, path, method, headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: origin } }, (res) => {
                    let text = ''; res.setEncoding('utf8'); res.on('data', (part) => { text += part; });
                    res.on('end', () => resolve({ status: res.statusCode!, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] || '', text }));
                });
                req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('HTTP test timeout')));
                req.end(body === undefined ? undefined : JSON.stringify(body));
            });
        }
        const path = '/api/library/favorites/math-bilibili-calculus-001';
        expect((await send('/api/library')).status).toBe(401);
        expect((await send(path, 'PUT', '', {})).status).toBe(401);
        expect((await send(path, 'DELETE')).status).toBe(401);
        const credentials = { username: 'library_alice', password: 'test-password-123' };
        const alice = await send('/api/auth/register', 'POST', '', credentials);
        const bob = await send('/api/auth/register', 'POST', '', { ...credentials, username: 'library_bob' });
        expect(alice.status).toBe(201); expect(bob.status).toBe(201);
        const list = await send('/api/library', 'GET', alice.cookie);
        expect(list.status).toBe(200); expect(JSON.parse(list.text).total).toBeGreaterThanOrEqual(6);
        expect(JSON.parse(list.text).subject).toBe('math');
        for (const params of [
            { subject: 'english', module: '写作', englishScope: '英语二', stage: '强化' },
            { subject: 'politics', examYear: '2027' },
        ] as Record<string, string>[]) {
            const result = await send('/api/library?' + new URLSearchParams(params).toString(), 'GET', alice.cookie);
            expect(result.status).toBe(200);
            const data = JSON.parse(result.text);
            expect(data.total).toBeGreaterThan(0);
            for (const resource of data.resources) {
                expect(resource.subject).toBe(params.subject);
                if (params.module) expect(resource.module).toBe(params.module);
                if (params.stage) expect(resource.stages).toContain(params.stage);
                if (params.englishScope) expect(['通用', params.englishScope]).toContain(resource.englishScope);
                if (params.examYear) expect(resource.examYear).toBe(Number(params.examYear));
            }
        }
        for (const params of [
            { subject: 'history' }, { subject: 'math', module: '词汇' }, { subject: 'english', module: '高等数学' },
            { subject: 'politics', englishScope: '' }, { subject: 'math', examYear: '' },
            { subject: 'english', englishScope: '英语三' }, { subject: 'politics', examYear: 'latest' },
            { subject: 'politics', examYear: '2026.5' },
        ] as Record<string, string>[]) expect((await send('/api/library?' + new URLSearchParams(params).toString(), 'GET', alice.cookie)).status).toBe(400);
        for (const invalid of ['?stage=invalid', '?favorites=true', '?q=' + 'x'.repeat(161), '?module=a&module=b', '?userId=someone']) {
            expect((await send('/api/library' + invalid, 'GET', alice.cookie)).status).toBe(400);
        }
        expect((await send(path, 'PUT', alice.cookie, {}, 'http://evil.local')).status).toBe(403);
        expect((await send('/api/library/favorites/unknown-resource', 'PUT', alice.cookie, {})).status).toBe(404);
        expect((await send('/api/library/favorites/a!', 'PUT', alice.cookie, {})).status).toBe(400);
        for (let i = 0; i < 2; i++) expect((await send(path, 'PUT', alice.cookie, { userId: 'library_bob' })).status).toBe(200);
        expect(JSON.parse((await send('/api/library?favorites=1', 'GET', alice.cookie)).text).total).toBe(1);
        expect(JSON.parse((await send('/api/library?favorites=1', 'GET', bob.cookie)).text).total).toBe(0);
        expect((await send(path, 'DELETE', bob.cookie)).status).toBe(204);
        expect(JSON.parse((await send('/api/library?favorites=1', 'GET', alice.cookie)).text).total).toBe(1);
        expect((await send('/api/auth/logout', 'POST', alice.cookie, {})).status).toBe(204);
        expect((await send('/api/library', 'GET', alice.cookie)).status).toBe(401);
        const login = await send('/api/auth/login', 'POST', '', credentials);
        expect(JSON.parse((await send('/api/library?favorites=1', 'GET', login.cookie)).text).total).toBe(1);
        expect((await send(path, 'DELETE', login.cookie)).status).toBe(204);
        expect((await send(path, 'DELETE', login.cookie)).status).toBe(204);
        expect(JSON.parse((await send('/api/library?favorites=1', 'GET', login.cookie)).text).total).toBe(0);
        expect(db.query('SELECT COUNT(*) AS n FROM model_usage').get()).toEqual({ n: 0 });
    } finally {
        server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); db.close();
    }
});
