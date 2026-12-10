import { expect, test } from 'bun:test';
import type { Request, Response } from 'express';
import { readEnv } from '../config/env';
import { chatController } from '../controllers/chat.controller';
import { createOpenAiCompatibleProvider } from './openai-llm.provider';

test('validates endpoints and bounds without revealing a key', () => {
    expect(readEnv({}).LLM_MODEL).toBe('deepseek-flash');
    for (const url of ['http://example.com', 'https://user:pass@example.com', 'https://example.com?key=secret']) {
        expect(() => readEnv({ LLM_BASE_URL: url })).toThrow();
    }
    expect(() => readEnv({ PORT: '65536' })).toThrow();
    expect(() => readEnv({ LLM_TIMEOUT_MS: '300001' })).toThrow();
    expect(readEnv({ LLM_BASE_URL: 'http://127.0.0.1:1234/v1' }).LLM_BASE_URL).toContain('127.0.0.1');
});

test('rejects invalid upstream content and maps authentication failure', async () => {
    const config = { apiKey: 'test-only', baseUrl: 'https://example.com', model: 'test', timeoutMs: 1000, maxOutputTokens: 100 };
    for (const data of [null, {}, { choices: [{ message: { content: 123 } }] }]) {
        const provider = createOpenAiCompatibleProvider(config, async () => Response.json(data));
        await expect(provider.chat([{ role: 'user', content: '问题' }])).rejects.toMatchObject({ code: 'LLM_UPSTREAM' });
    }
    const provider = createOpenAiCompatibleProvider(config, async () => new Response('secret upstream detail', { status: 401 }));
    await expect(provider.chat([])).rejects.toMatchObject({ code: 'LLM_AUTH', status: 502 });
});

test('chat controller validates requests and returns an explicitly marked mock answer', async () => {
    const previous = process.env.LLM_PROVIDER;
    process.env.LLM_PROVIDER = 'mock';
    async function send(body: unknown) {
        let status = 200;
        let data: { message?: string; error?: { code: string } } = {};
        const response = {
            status(value: number) { status = value; return response; },
            json(value: typeof data) { data = value; return response; },
        };
        await chatController.sendMessage({ body } as Request, response as unknown as Response);
        return { status, data };
    }
    try {
        const bad = await send({ prompt: '   ', conversationId: crypto.randomUUID() });
        expect(bad.status).toBe(400);
        expect(bad.data.error?.code).toBe('VALIDATION_ERROR');
        const good = await send({ prompt: '  什么是极限？  ', conversationId: crypto.randomUUID() });
        expect(good.status).toBe(200);
        expect(good.data.message).toContain('本地模拟回答');
        expect(good.data.message).toContain('什么是极限？');
        expect(good.data).not.toHaveProperty('apiKey');
    } finally {
        if (previous === undefined) delete process.env.LLM_PROVIDER;
        else process.env.LLM_PROVIDER = previous;
    }
});
