import { getLlmProvider } from '../providers/llm.provider';
import type { ChatMessage, LlmProvider } from '../providers/llm.types';
import { buildKaoyanSystemPrompt } from '../prompts/load-prompt';

type SendMessageInput = {
    prompt: string;
    conversationId: string;
};

export function createChatService(
    provider: LlmProvider,
    systemPrompt = buildKaoyanSystemPrompt()
) {
    return {
        async sendMessage({ prompt }: SendMessageInput) {
            const messages: ChatMessage[] = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt },
            ];
            const result = await provider.chat(messages);
            return {
                id: crypto.randomUUID(),
                message: result.content,
                model: result.model,
                usage: result.usage,
            };
        },
    };
}

export const chatService = {
    sendMessage(input: SendMessageInput) {
        return createChatService(getLlmProvider()).sendMessage(input);
    },
};
