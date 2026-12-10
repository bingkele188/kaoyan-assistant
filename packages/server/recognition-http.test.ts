import { expect, test } from 'bun:test';
import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { openDatabase } from './database/database';
import { createApp } from './app';

test('photo API requires login and same origin, isolates image/recognition records, and replays mock recognition without paid calls', async () => {
    const saved = { RECOGNITION_PROVIDER: process.env.RECOGNITION_PROVIDER, IMAGE_STORAGE_PATH: process.env.IMAGE_STORAGE_PATH };
    const directory = await mkdtemp(join(tmpdir(), 'kaoyan-photo-http-'));
    process.env.RECOGNITION_PROVIDER = 'mock'; process.env.IMAGE_STORAGE_PATH = directory;
    const db = openDatabase(':memory:');
    const server = createApp(db, { origin: 'http://study.local' }).listen(0, '127.0.0.1');
    try {
        await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const address = server.address(); if (!address || typeof address === 'string') throw new Error('port missing');
        function send(path: string, method = 'GET', cookie = '', body?: unknown, origin = 'http://study.local') {
            return new Promise<{ status: number; cookie: string; data: any }>((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port: (address as { port: number }).port, path, method, headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' } }, (res) => {
                    let text = ''; res.setEncoding('utf8'); res.on('data', (s) => { text += s; }); res.on('end', () => { let data; try { data = JSON.parse(text); } catch { data = text; } resolve({ status: res.statusCode!, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] || '', data }); });
                });
                req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('timeout'))); req.end(body === undefined ? undefined : JSON.stringify(body));
            });
        }
        expect((await send('/api/images/recognition-config')).status).toBe(401);
        const a = await send('/api/auth/register', 'POST', '', { username: 'photo_alice', password: 'test-password-123' });
        const b = await send('/api/auth/register', 'POST', '', { username: 'photo_bob', password: 'test-password-123' });
        const config = await send('/api/images/recognition-config', 'GET', a.cookie);
        expect(config.data).toMatchObject({ enabled: true, mock: true }); expect(config.data).not.toHaveProperty('apiKey');
        const png = await sharp({ create: { width: 80, height: 80, channels: 3, background: 'white' } }).png().toBuffer();
        const upload = await send('/api/images', 'POST', a.cookie, { mime: 'image/png', base64: png.toString('base64') });
        expect(upload.status).toBe(201); const image = upload.data.image;
        const body = { subject: '考研数学', requestId: crypto.randomUUID() }; const path = `/api/images/${image.id}/recognize`;
        expect((await send(path, 'POST', '', body)).status).toBe(401);
        expect((await send(path, 'POST', a.cookie, body, 'http://evil.example')).status).toBe(403);
        expect((await send(path, 'POST', b.cookie, body)).status).toBe(404);
        expect((await send(path, 'POST', a.cookie, { ...body, imageUrl: 'http://127.0.0.1/secret' })).status).toBe(400);
        const recognized = await send(path, 'POST', a.cookie, body);
        expect(recognized.status).toBe(200); expect(recognized.data.recognition.mock).toBe(true);
        expect((await send(path, 'POST', a.cookie, body)).data.recognition.id).toBe(recognized.data.recognition.id);
        expect((await send(`/api/images/recognitions/${recognized.data.recognition.id}`, 'GET', b.cookie)).status).toBe(404);
        expect((await send(image.url, 'GET', b.cookie)).status).toBe(404);
        const c = await send('/api/conversations', 'POST', a.cookie, {});
        expect((await send(`/api/conversations/${c.data.conversation.id}/stream`, 'POST', a.cookie, { prompt: '未确认题目', requestId: crypto.randomUUID(), recognitionId: recognized.data.recognition.id })).status).toBe(400);
        expect(db.query('SELECT COUNT(*) AS n FROM model_usage').get()).toEqual({ n: 0 });
        expect((await send(image.url, 'DELETE', a.cookie)).status).toBe(204);
        expect((await send(`/api/images/recognitions/${recognized.data.recognition.id}`, 'GET', a.cookie)).status).toBe(404);
    } finally {
        server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); db.close();
        for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
        await rm(directory, { recursive: true, force: true });
    }
});
