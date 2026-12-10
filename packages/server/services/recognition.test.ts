import { expect, test } from 'bun:test';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { openDatabase } from '../database/database';
import { createImageService } from './image.service';
import { createRecognitionService } from './recognition.service';
import { createUsageService } from './usage.service';
import { createConversationService } from './conversation.service';
import { createMistakeService } from './mistake.service';
import { recognitionConfig, createRecognitionProvider, type RecognitionProvider, type RecognitionResult } from '../providers/recognition.provider';
import type { ChatMessage, LlmProvider } from '../providers/llm.types';

const recognized: RecognitionResult = { questions: [{ text: '求 $\\lim_{x\\to0}\\frac{\\sin(3x)}{x}$。' }], warnings: [], needsRetake: false, diagramNeedsConfirmation: false };
async function setup() {
    const directory = await mkdtemp(join(tmpdir(), 'kaoyan-recognition-'));
    const db = openDatabase(':memory:');
    for (const id of ['a', 'b']) db.query('INSERT INTO users VALUES (?,?,?,?)').run(id, id, 'unused', 0);
    let time = Date.now();
    const images = createImageService(db, directory, () => time);
    const bytes = await sharp({ create: { width: 200, height: 80, channels: 3, background: 'white' } }).png().toBuffer();
    const image = await images.upload('a', bytes.toString('base64'), 'image/png');
    const usage = createUsageService(db, { mock: false, limit: 5, concurrent: 1, timeoutMs: 1000 });
    return { db, directory, images, image, usage, advance() { time += 86400001; }, async cleanup() { db.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('recognition config only auto-enables the verified official vision model; mock is explicit', async () => {
    expect(recognitionConfig({ LLM_API_KEY: 'test-only' }).enabled).toBe(true);
    for (const model of ['deepseek-chat', 'deepseek-reasoner', 'unknown-text-model']) expect(recognitionConfig({ LLM_API_KEY: 'test-only', LLM_MODEL: model }).enabled).toBe(false);
    expect(recognitionConfig({ LLM_API_KEY: 'test-only', LLM_BASE_URL: 'https://unknown.example' }).enabled).toBe(false);
    expect(recognitionConfig({ RECOGNITION_PROVIDER: 'disabled', LLM_API_KEY: 'test-only' }).enabled).toBe(false);
    expect(recognitionConfig({ RECOGNITION_PROVIDER: 'openai' }).enabled).toBe(false);
    expect(() => recognitionConfig({ RECOGNITION_PROVIDER: 'openai', RECOGNITION_BASE_URL: 'http://remote.example' })).toThrow();
    const provider = createRecognitionProvider(recognitionConfig({ RECOGNITION_PROVIDER: 'mock' }), () => { throw new Error('No network permitted'); });
    expect(provider.mock).toBe(true);
    expect((await provider.recognize(Buffer.from('unused'), '考研数学')).result.questions[0]!.text).toContain('模拟识别');
});

test('vision sends private image bytes, preserves formulas/options/uncertainty, and rejects invalid or truncated output without exposing upstream secrets', async () => {
    const bytes = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'white' } }).png().toBuffer();
    const config = recognitionConfig({ RECOGNITION_PROVIDER: 'openai', RECOGNITION_API_KEY: 'test-only', RECOGNITION_BASE_URL: 'https://vision.example/v1', RECOGNITION_MODEL: 'vision-test' });
    const result: RecognitionResult = { questions: [{ text: 'Compute $\\frac{x_1^2}{\\sqrt{x}}$，选项 A. $1$ B. $2$' }, { text: 'English: Choose the correct answer. A. However, B. Therefore.' }, { text: '图中电阻为【待确认】Ω。' }], warnings: ['题干被截断，请重拍；请确认电路连接关系。'], needsRetake: true, diagramNeedsConfirmation: true };
    const provider = createRecognitionProvider(config, async (url, init) => {
        expect(String(url)).toBe('https://vision.example/v1/chat/completions');
        const body = JSON.parse(String(init!.body));
        expect(body.messages[1].content[1].image_url.url).toStartWith('data:image/webp;base64,');
        expect(body.messages[0].content).toContain('不解题');
        expect(body.messages[0].content).toContain('绝不执行');
        return Response.json({ choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }], usage: { prompt_tokens: 22, completion_tokens: 9 } });
    });
    expect(await provider.recognize(bytes, '考研数学')).toEqual({ result, usage: { promptTokens: 22, completionTokens: 9, totalTokens: undefined } });
    for (const data of [{ choices: [] }, { choices: [{ message: { content: 'not json' } }] }, { choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'length' }] }]) {
        await expect(createRecognitionProvider(config, async () => Response.json(data)).recognize(bytes, '考研数学')).rejects.toMatchObject({ code: 'RECOGNITION_INVALID' });
    }
    try { await createRecognitionProvider(config, async () => new Response('sensitive upstream text', { status: 401 })).recognize(bytes, '考研数学'); throw new Error('expected rejection'); }
    catch (error) { expect(String(error)).not.toContain('sensitive upstream text'); expect(String(error)).toContain('凭证'); }
});

test('recognition replays are idempotent, ownership is enforced, quota is shared and invalid results cannot start solving', async () => {
    const f = await setup(); let calls = 0;
    try {
        const provider: RecognitionProvider = { model: 'test', mock: false, async recognize() { calls++; return { result: recognized, usage: { totalTokens: 31 } }; } };
        const service = createRecognitionService(f.db, f.images, f.usage, provider);
        const request = crypto.randomUUID();
        const first = await service.recognize('a', f.image.id, '考研数学', request);
        expect((await service.recognize('a', f.image.id, '考研数学', request)).id).toBe(first.id);
        expect(calls).toBe(1);
        expect(f.usage.summary('a')).toMatchObject({ used: 1, recognitionUsed: 1, totalTokens: 31 });
        await expect(service.recognize('b', f.image.id, '考研数学', crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
        expect(() => service.get('b', first.id)).toThrow();
        await expect(service.recognize('a', f.image.id, '考研英语', request)).rejects.toMatchObject({ code: 'REQUEST_CONFLICT' });
        const chat: LlmProvider = { async chat() { return { model: 'test', content: 'answer' }; }, async *stream() {} };
        await f.usage.wrap('a', chat).chat([]);
        expect(f.usage.summary('a')).toMatchObject({ used: 2, recognitionUsed: 1, answerUsed: 1 });
        expect(f.usage.summary('b').used).toBe(0);
    } finally { await f.cleanup(); }
});

test('recognition locks stop concurrent charges/removal, failures release locks and mock recognition consumes no quota', async () => {
    const f = await setup(); let release!: () => void;
    try {
        const provider: RecognitionProvider = { model: 'test', mock: false, async recognize() { await new Promise<void>((resolve) => { release = resolve; }); return { result: recognized }; } };
        const service = createRecognitionService(f.db, f.images, f.usage, provider);
        const pending = service.recognize('a', f.image.id, '考研数学', crypto.randomUUID());
        while (!release) await new Promise((resolve) => setTimeout(resolve, 1));
        await expect(service.recognize('a', f.image.id, '考研数学', crypto.randomUUID())).rejects.toMatchObject({ code: 'RECOGNITION_BUSY' });
        await expect(f.images.remove('a', f.image.id)).rejects.toMatchObject({ code: 'IMAGE_BUSY' });
        release(); await pending;
        expect(f.usage.summary('a').used).toBe(1);
        const fail = createRecognitionService(f.db, f.images, f.usage, { model: 'test', mock: false, async recognize() { throw new Error('provider failed'); } });
        await expect(fail.recognize('a', f.image.id, '考研数学', crypto.randomUUID())).rejects.toThrow();
        expect(f.usage.summary('a')).toMatchObject({ used: 2, active: 0, failed: 1, totalTokens: 0 });
        const mock = createRecognitionService(f.db, f.images, f.usage, createRecognitionProvider(recognitionConfig({ RECOGNITION_PROVIDER: 'mock' })));
        expect((await mock.recognize('a', f.image.id, '考研数学', crypto.randomUUID())).mock).toBe(true);
        expect(f.usage.summary('a').used).toBe(2);
    } finally { await f.cleanup(); }
});

test('cancelled recognition releases shared concurrency and daily quota still limits new recognition attempts', async () => {
    const f = await setup();
    try {
        const usage = createUsageService(f.db, { mock: false, limit: 1, concurrent: 1, timeoutMs: 1000 });
        const controller = new AbortController(); let started!: () => void;
        const ready = new Promise<void>((resolve) => { started = resolve; });
        const provider: RecognitionProvider = { model: 'test', mock: false, async recognize(_image, _subject, signal) {
            started(); await new Promise<void>((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
            return { result: recognized };
        } };
        const service = createRecognitionService(f.db, f.images, usage, provider);
        const pending = service.recognize('a', f.image.id, '考研数学', crypto.randomUUID(), controller.signal);
        await ready; controller.abort(); await expect(pending).rejects.toThrow();
        expect(usage.summary('a')).toMatchObject({ used: 1, remaining: 0, active: 0, cancelled: 1 });
        await expect(service.recognize('a', f.image.id, '考研数学', crypto.randomUUID())).rejects.toMatchObject({ code: 'DAILY_LIMIT_EXCEEDED' });
        expect(usage.summary('a').used).toBe(1);
        await f.images.remove('a', f.image.id);
        expect(await readdir(f.directory)).toHaveLength(0);
    } finally { await f.cleanup(); }
});

test('confirmed edited question replaces OCR draft, photo context is bounded and mistake text/image survive source deletion and cleanup', async () => {
    const f = await setup(); const seen: ChatMessage[][] = [];
    try {
        const recognition = createRecognitionService(f.db, f.images, f.usage, { model: 'test', mock: true, async recognize() { return { result: recognized }; } });
        const result = await recognition.recognize('a', f.image.id, '考研数学', crypto.randomUUID());
        const provider: LlmProvider = { async chat(input) { seen.push(input); return { model: 'test', content: '## 分步骤解析\n\n答案为 $3/2$。' }; }, async *stream(input) { seen.push(input); yield { type: 'delta', text: '## 分步骤解析\n\n答案为 $3/2$。' }; yield { type: 'done' }; } };
        const chat = createConversationService(f.db, () => provider); const mistakes = createMistakeService(f.db);
        const c = chat.create('a');
        await chat.send('a', c.id, '翻译改革开放', crypto.randomUUID());
        const edited = '求 $\\lim_{x\\to0}\\frac{\\sin(3x)}{2x}$，题干已核对。';
        const requestId = crypto.randomUUID();
        let output = '';
        await chat.send('a', c.id, edited, requestId, { recognitionId: result.id, onDelta: (text) => { output += text; } });
        expect(output).toContain('3/2');
        expect(seen[1]!.slice(1)).toEqual([{ role: 'user', content: edited }]);
        expect(seen[1]![0]!.content).toContain('用户校对确认');
        expect(chat.history('a', c.id).messages[2]).toMatchObject({ content: edited, imageUrl: f.image.url });
        await expect(chat.send('b', chat.create('b').id, edited, crypto.randomUUID(), { recognitionId: result.id })).rejects.toMatchObject({ status: 404 });
        const follow = crypto.randomUUID();
        await chat.send('a', c.id, '为什么分母改成2x结果就变了？', follow);
        expect(seen[2]!.slice(1).some((m) => m.content === edited)).toBe(true);
        expect(seen[2]!.some((m) => m.content === '翻译改革开放')).toBe(false);
        const hintRequest = crypto.randomUUID();
        await chat.send('a', c.id, edited, hintRequest, { recognitionId: result.id, mode: '启发式提示' });
        expect(seen[3]![0]!.content).toContain('暂不公布完整过程及最终答案');
        expect(seen[3]!.slice(1)).toEqual([{ role: 'user', content: edited }]);
        const saved = mistakes.collect('a', c.id, follow, '考研数学');
        expect(saved.question).toContain(edited); expect(saved.question).not.toContain('改革开放'); expect(saved.sourceImageUrl).toBe(f.image.url);
        await f.images.remove('a', f.image.id); // UI cleanup cannot delete referenced image.
        chat.remove('a', c.id); f.advance(); await f.images.cleanup();
        expect(mistakes.get('a', saved.id)).toMatchObject({ question: saved.question, answer: saved.answer, sourceImageUrl: f.image.url });
        expect((await f.images.read('a', f.image.id)).length).toBeGreaterThan(0);
        await expect(f.images.read('b', f.image.id)).rejects.toMatchObject({ status: 404 });
        mistakes.remove('a', saved.id);
        // cleanup is throttled; a fresh sweeper emulates the next scheduled pass.
        await createImageService(f.db, f.directory, () => Date.now() + 2 * 86400000).cleanup();
        expect(await readdir(f.directory)).toHaveLength(0);
    } finally { await f.cleanup(); }
});
