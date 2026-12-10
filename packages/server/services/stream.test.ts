import { test, expect } from 'bun:test';
import { openDatabase } from '../database/database';
import { createConversationService } from './conversation.service';
import type { LlmProvider } from '../providers/llm.types';
import { readChatStream } from '../../client/src/lib/chat-stream';

function setup(provider: LlmProvider) {
    const db = openDatabase(':memory:');
    db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run('student', 'student', 'test-only', 0);
    const service = createConversationService(db, () => provider);
    return { db, service, id: service.create('student').id };
}

test('stream saves only completed answer and injects subject and mode', async () => {
    let system = '';
    const provider: LlmProvider = {
        async chat() { throw new Error('should use stream'); },
        async *stream(messages) { system = messages[0]!.content; yield { type: 'delta', text: '极限' }; yield { type: 'delta', text: '定义' }; yield { type: 'done' }; },
    };
    const { db, service, id } = setup(provider);
    try {
        let text = '';
        await service.send('student', id, '解释', crypto.randomUUID(), { subject: '考研数学', mode: '启发式提示', onDelta: (part) => { text += part; } });
        expect(text).toBe('极限定义');
        expect(system).toContain('当前科目：考研数学');
        expect(system).toContain('当前模式：启发式提示');
        expect(service.history('student', id).messages[1]).toMatchObject({ content: text, status: 'completed' });
    } finally { db.close(); }
});

test('interrupted or cancelled stream fails without saving partial output as a complete answer', async () => {
    const abort = new AbortController();
    const provider: LlmProvider = {
        async chat() { throw new Error('unused'); },
        async *stream() { yield { type: 'delta', text: '部分内容' }; },
    };
    const { db, service, id } = setup(provider);
    try {
        await expect(service.send('student', id, '中断', crypto.randomUUID(), { onDelta() {} })).rejects.toMatchObject({ code: 'LLM_INCOMPLETE' });
        await expect(service.send('student', id, '停止', crypto.randomUUID(), { signal: abort.signal, onDelta() { abort.abort(); } })).rejects.toThrow();
        expect(service.history('student', id).pending).toBe(false);
        expect(service.history('student', id).messages.filter((message) => message.role === 'bot').every((message) => message.status === 'failed')).toBe(true);
    } finally { db.close(); }
});

test('browser stream reader handles split UTF8 and event boundaries and rejects missing done', async () => {
    const payload = new TextEncoder().encode('data: {"type":"delta","text":"数学"}\r\n\r\ndata: {"type":"done"}\n\n');
    const response = new Response(new ReadableStream({ start(controller) { for (const byte of payload) controller.enqueue(new Uint8Array([byte])); controller.close(); } }));
    let text = '';
    await readChatStream(response, (part) => { text += part; });
    expect(text).toBe('数学');
    await expect(readChatStream(new Response('data: {"type":"delta","text":"partial"}\n\n'), () => {})).rejects.toThrow('未完整保存');
    await expect(readChatStream(new Response('data: {"type":"error","message":"服务失败"}\n\n'), () => {})).rejects.toThrow('服务失败');
});
