export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
    role: ChatRole;
    content: string;
};

export type LlmUsage = {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
};

export type LlmChatResult = {
    content: string;
    model: string;
    usage?: LlmUsage;
};

export type LlmStreamEvent =
    | { type: 'delta'; text: string }
    | { type: 'done'; usage?: LlmUsage; model?: string }
    | { type: 'error'; message: string };

export type LlmRequestOptions = {
    signal?: AbortSignal;
    maxTokens?: number;
};

export interface LlmProvider {
    chat(
        messages: ChatMessage[],
        options?: LlmRequestOptions
    ): Promise<LlmChatResult>;
    stream(
        messages: ChatMessage[],
        options?: LlmRequestOptions
    ): AsyncIterable<LlmStreamEvent>;
}
