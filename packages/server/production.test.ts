import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { openDatabase } from './database/database';
import { createApp } from './app';

test('production serves SPA and assets, protects API, and uses Secure cookies without exposing dotfiles', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kaoyan-production-'));
    const db = openDatabase(':memory:');
    mkdirSync(join(directory, 'assets'));
    writeFileSync(join(directory, 'index.html'), '<html><body>test-spa-entry</body></html>');
    writeFileSync(join(directory, 'assets', 'app-test.js'), 'console.log("test");');
    writeFileSync(join(directory, '.env'), 'TEST_ONLY_SECRET=hidden');
    const app = createApp(db, { production: true, origin: 'https://study.example', staticRoot: directory });
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise<void>((resolve) => server.once('listening', resolve));
        const address = server.address(); if (!address || typeof address === 'string') throw new Error();
        function send(path: string, body?: unknown, origin = 'https://study.example', cookie = '') {
            return new Promise<{ status: number; body: string; headers: Record<string, any> }>((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port: (address as { port: number }).port, path, method: body ? 'POST' : 'GET', headers: { Accept: 'text/html', 'Content-Type': 'application/json', Origin: origin, Cookie: cookie } }, (res) => {
                    let text = ''; res.setEncoding('utf8'); res.on('data', (part) => text += part); res.on('end', () => resolve({ status: res.statusCode!, body: text, headers: res.headers }));
                }); req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
            });
        }
        expect((await send('/')).body).toContain('test-spa-entry');
        const fallback = await send('/settings');
        expect(fallback.body).toContain('test-spa-entry');
        expect(fallback.headers['cache-control']).toBe('no-cache');
        expect(fallback.headers['x-frame-options']).toBe('DENY');
        const asset = await send('/assets/app-test.js');
        expect(asset.status).toBe(200);
        expect(asset.headers['cache-control']).toContain('immutable');
        expect((await send('/assets/missing.js')).status).toBe(404);
        const dotfile = await send('/.env');
        expect(dotfile.status).toBe(404);
        expect(dotfile.body).not.toContain('TEST_ONLY_SECRET');
        expect((await send('/api/dashboard')).status).toBe(401);
        const account = { username: 'production_test', password: 'test-password-123' };
        expect((await send('/api/auth/register', account, 'https://evil.example')).status).toBe(403);
        const registered = await send('/api/auth/register', account);
        expect(registered.status).toBe(201);
        expect(registered.headers['set-cookie'][0]).toContain('; Secure');
        expect(registered.headers['set-cookie'][0]).toContain('HttpOnly');
        const cookie = registered.headers['set-cookie'][0].split(';')[0];
        const notFound = await send('/api/unknown', undefined, 'https://study.example', cookie);
        expect(notFound.status).toBe(404);
        expect(JSON.parse(notFound.body).error.code).toBe('NOT_FOUND');
        expect((await send('/api/health')).status).toBe(200);
    } finally {
        server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
        db.close(); rmSync(directory, { recursive: true, force: true });
    }
});

test('production rejects invalid origins and missing build output', () => {
    const db = openDatabase(':memory:');
    try {
        for (const origin of [undefined, 'http://study.example', 'https://study.example/path', 'https://user:pass@study.example', 'https://study.example/']) expect(() => createApp(db, { production: true, origin })).toThrow();
        expect(() => createApp(db, { production: true, origin: 'https://study.example', staticRoot: join(tmpdir(), `missing-${crypto.randomUUID()}`) })).toThrow('bun run build');
    } finally { db.close(); }
});
