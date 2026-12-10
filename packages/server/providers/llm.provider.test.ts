import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../errors/app-error';
import { createChatService } from '../services/chat.service';
import { createMockLlmProvider } from './mock-llm.provider';
import {
    completionsUrl,
    createOpenAiCompatibleProvider,
    type ChatFetch,
} from './openai-llm.provider';
import type { ChatMessage, LlmProvider } from './llm.types';

const config = {
    apiKey: 'test-key',
    baseUrl: 'https://api.example.com/v1',
    model: 'demo-model',
    timeoutMs: 1000,
    maxOutputTokens: 128,
};

describe('openai compatible provider', () => {
    test('builds the chat completions url', () => {
        expect(completionsUrl('https://api.deepseek.com')).toBe(
            'https://api.deepseek.com/chat/completions'
        );
        expect(completionsUrl('https://api.deepseek.com/v1/')).toBe(
            'https://api.deepseek.com/v1/chat/completions'
        );
    });

    test('returns content and usage without calling a real model', async () => {
        const seen: { url?: string; authorization?: string; body?: string } =
            {};
        const fetchImpl: ChatFetch = async (input, init) => {
            seen.url = String(input);
            seen.authorization =
                (init?.headers as Record<string, string>).Authorization ?? '';
            seen.body = String(init?.body);
            return new Response(
                JSON.stringify({
                    model: 'demo-model',
                    choices: [{ message: { content: '导数表示变化率。' } }],
                    usage: {
                        prompt_tokens: 10,
                        completion_tokens: 6,
                        total_tokens: 16,
                    },
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        };

        const provider = createOpenAiCompatibleProvider(config, fetchImpl);
        const result = await provider.chat([
            { role: 'system', content: 'sys' },
            { role: 'user', content: '什么是导数？' },
        ]);

        expect(result.content).toBe('导数表示变化率。');
        expect(result.usage?.totalTokens).toBe(16);
        expect(seen.url).toBe('https://api.example.com/v1/chat/completions');
        expect(seen.authorization).toBe('Bearer test-key');
        expect(seen.body).toContain('"role":"system"');
        expect(seen.body).not.toContain('test-key');
    });

    test('stitches stream events split across network chunks', async () => {
        const payload = [
            'data: {"choices":[{"delta":{"content":"勾股"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"定理"}}]}\n\n',
            'data: {"choices":[{"finish_reason":"stop"}],"usage":{"total_tokens":4}}\n\n',
            'data: [DONE]\n\n',
        ].join('');
        const cut = Math.floor(payload.length / 2);

        const fetchImpl: ChatFetch = async () =>
            new Response(
                new ReadableStream({
                    start(controller) {
                        const encoder = new TextEncoder();
                        controller.enqueue(encoder.encode(payload.slice(0, cut)));
                        controller.enqueue(encoder.encode(payload.slice(cut)));
                        controller.close();
                    },
                }),
                { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
            );

        const provider = createOpenAiCompatibleProvider(config, fetchImpl);
        let text = '';
        let done = false;
        for await (const event of provider.stream([
            { role: 'user', content: '证明勾股定理' },
        ])) {
            if (event.type === 'delta') text += event.text;
            if (event.type === 'done') done = true;
        }

        expect(text).toBe('勾股定理');
        expect(done).toBe(true);
    });

    test('reports a missing key, rate limit, and timeout', async () => {
        const missing = createOpenAiCompatibleProvider(
            { ...config, apiKey: '  ' },
            (async () => {
                throw new Error('fetch should not run');
            }) as ChatFetch
        );
        await expect(
            missing.chat([{ role: 'user', content: 'hi' }])
        ).rejects.toMatchObject({ code: 'LLM_NOT_CONFIGURED', status: 503 });

        const limited = createOpenAiCompatibleProvider(config, (async () => {
            return new Response('{}', { status: 429 });
        }) as ChatFetch);
        await expect(
            limited.chat([{ role: 'user', content: 'hi' }])
        ).rejects.toMatchObject({ code: 'LLM_RATE_LIMITED', status: 429 });

        const timeout = createOpenAiCompatibleProvider(config, (async () => {
            const error = new Error('timed out');
            error.name = 'TimeoutError';
            throw error;
        }) as ChatFetch);
        await expect(
            timeout.chat([{ role: 'user', content: 'hi' }])
        ).rejects.toBeInstanceOf(AppError);
        await expect(
            timeout.chat([{ role: 'user', content: 'hi' }])
        ).rejects.toMatchObject({ code: 'LLM_TIMEOUT' });
    });
});

describe('chat service', () => {
    test('sends the server prompt and only the current user question', async () => {
        const seen: ChatMessage[][] = [];
        const provider: LlmProvider = {
            async chat(messages) {
                seen.push(messages);
                return { content: '好的。', model: 'mock' };
            },
            async *stream() {
                yield { type: 'done' };
            },
        };

        const service = createChatService(provider, '考研系统提示');
        const response = await service.sendMessage({
            prompt: '请讲极限',
            conversationId: crypto.randomUUID(),
        });

        expect(response.message).toBe('好的。');
        expect(seen[0]).toEqual([
            { role: 'system', content: '考研系统提示' },
            { role: 'user', content: '请讲极限' },
        ]);
    });

    test('mock provider answers without a network call', async () => {
        const service = createChatService(createMockLlmProvider(), '提示');
        const response = await service.sendMessage({
            prompt: '英语作文怎么改？',
            conversationId: crypto.randomUUID(),
        });
        expect(response.message).toContain('英语作文怎么改？');
        expect(response.model).toBe('mock-kaoyan');
    });
});

describe('kaoyan prompt', () => {
    test('covers the required answering rules', () => {
        const prompt = readFileSync(
            join(import.meta.dir, '../prompts/kaoyan-assistant.txt'),
            'utf8'
        );
        for (const phrase of [
            '简体中文',
            '启发式',
            '修改稿',
            '不要编造',
            '生成练习',
            '官方',
        ]) {
            expect(prompt).toContain(phrase);
        }
    });
});
