import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createHttpServer, request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer, loadConfigFromFile } from 'vite';

test('Vite API proxy preserves browser Host and Origin for backend validation', async () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, fileURLToPath(new URL('../vite.config.ts', import.meta.url)));
    const proxy = loaded.config.server.proxy['/api'];
    assert.equal(typeof proxy, 'object');
    assert.equal(proxy.changeOrigin, false);
    const backend = createHttpServer((req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ host: req.headers.host, origin: req.headers.origin, path: req.url }));
    });
    await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve));
    let vite;
    try {
        vite = await createServer({
            root, configFile: false, logLevel: 'silent',
            server: { host: '127.0.0.1', port: 0, proxy: {
                '/api': { ...proxy, target: `http://127.0.0.1:${backend.address().port}` },
            } },
        });
        await vite.listen();
        const port = vite.httpServer.address().port;
        async function send(origin) {
            return new Promise((resolve, reject) => {
                const req = request({ hostname: '127.0.0.1', port, path: '/api/auth/register', method: 'POST', headers: {
                    Origin: origin, 'Content-Type': 'application/json',
                } }, (res) => {
                    let body = '';
                    res.setEncoding('utf8');
                    res.on('data', (part) => { body += part; });
                    res.on('end', () => resolve(JSON.parse(body)));
                });
                req.on('error', reject);
                req.end('{}');
            });
        }
        const origin = `http://127.0.0.1:${port}`;
        const valid = await send(origin);
        assert.equal(valid.host, `127.0.0.1:${port}`);
        assert.equal(valid.origin, origin);
        assert.equal(valid.path, '/api/auth/register');
        // Do not rewrite an untrusted Origin into a trusted one.
        const invalid = await send('https://untrusted.example');
        assert.equal(invalid.origin, 'https://untrusted.example');
        assert.notEqual(invalid.origin, `http://${invalid.host}`);
    } finally {
        if (vite) await vite.close();
        backend.closeAllConnections();
        await new Promise((resolve) => backend.close(resolve));
    }
});
