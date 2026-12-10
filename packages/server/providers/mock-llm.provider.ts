import type {
    ChatMessage,
    LlmProvider,
    LlmStreamEvent,
} from './llm.types';

const MOCK_MODEL = 'mock-kaoyan';

export function createMockLlmProvider(): LlmProvider {
    return {
        async chat(messages) {
            const content = mockAnswer(messages);
            return {
                content,
                model: MOCK_MODEL,
                usage: {
                    promptTokens: 12,
                    completionTokens: content.length,
                    totalTokens: 12 + content.length,
                },
            };
        },

        async *stream(messages, options) {
            const content = mockAnswer(messages);
            const chunks = content.match(/[\s\S]{1,8}/g) ?? [content];
            for (const text of chunks) {
                options?.signal?.throwIfAborted();
                await new Promise((resolve) => setTimeout(resolve, 35));
                options?.signal?.throwIfAborted();
                yield { type: 'delta', text } satisfies LlmStreamEvent;
            }
            yield {
                type: 'done',
                model: MOCK_MODEL,
                usage: {
                    promptTokens: 12,
                    completionTokens: content.length,
                    totalTokens: 12 + content.length,
                },
            };
        },
    };
}

function mockAnswer(messages: ChatMessage[]) {
    const question = [...messages].reverse().find((message) => message.role === 'user');
    const text = question?.content.trim() || '请补充你的问题。';
    return [
        '这是本地模拟回答，没有调用云端模型。',
        `你的问题是：${text}`,
        '真实使用时，服务器会把问题和必要的历史内容发送给已配置的云端模型。',
    ].join('\n\n');
}
