import { readEnv } from '../config/env';
import { createMockLlmProvider } from './mock-llm.provider';
import { createOpenAiCompatibleProvider } from './openai-llm.provider';
import type { LlmProvider } from './llm.types';

export function createLlmProvider(
    source: NodeJS.ProcessEnv = process.env
): LlmProvider {
    const env = readEnv(source);
    if (env.LLM_PROVIDER === 'mock') {
        return createMockLlmProvider();
    }

    return createOpenAiCompatibleProvider({
        apiKey: env.LLM_API_KEY,
        baseUrl: env.LLM_BASE_URL,
        model: env.LLM_MODEL,
        timeoutMs: env.LLM_TIMEOUT_MS,
        maxOutputTokens: env.MAX_OUTPUT_TOKENS,
    });
}

let cached: LlmProvider | null = null;

export function getLlmProvider() {
    if (!cached) cached = createLlmProvider();
    return cached;
}
