import { AppError } from '../errors/app-error';
import { iterateSseData } from './sse';
import type {
    ChatMessage,
    LlmChatResult,
    LlmProvider,
    LlmRequestOptions,
    LlmStreamEvent,
    LlmUsage,
} from './llm.types';

export type ChatFetch = (
    input: string | URL | Request,
    init?: RequestInit
) => Promise<Response>;

export type OpenAiProviderConfig = {
    apiKey: string;
    baseUrl: string;
    model: string;
    timeoutMs: number;
    maxOutputTokens: number;
};

type ChoicePayload = {
    choices?: Array<{
        message?: { content?: string | null };
        delta?: { content?: string | null };
        finish_reason?: string | null;
    }>;
    usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
    };
    model?: string;
    error?: { message?: string };
};

export function createOpenAiCompatibleProvider(
    config: OpenAiProviderConfig,
    fetchImpl: ChatFetch = fetch
): LlmProvider {
    return {
        chat(messages, options) {
            return complete(config, fetchImpl, messages, false, options).then(
                (result) => {
                    if (!result.content.trim()) {
                        throw new AppError(
                            502,
                            'LLM_EMPTY',
                            '模型没有返回有效内容，请重试。'
                        );
                    }
                    return result;
                }
            );
        },

        async *stream(messages, options) {
            requireApiKey(config.apiKey);
            const signal = combineSignal(options?.signal, config.timeoutMs);
            let response: Response;
            try {
                response = await fetchImpl(completionsUrl(config.baseUrl), {
                    method: 'POST',
                    redirect: 'error',
                    headers: headers(config.apiKey),
                    body: JSON.stringify(body(config, messages, true, options)),
                    signal,
                });
            } catch (error) {
                if (error instanceof AppError) throw error;
                throw mapTransportError(error, options?.signal);
            }

            if (!response.ok || !response.body) {
                throw await mapHttpError(response);
            }

            let content = '';
            let completed = false;
            let model = config.model;
            let usage: LlmUsage | undefined;
            try {
                for await (const data of iterateSseData(response.body)) {
                    if (data === '[DONE]') { completed = true; break; }

                    let payload: ChoicePayload;
                    try {
                        payload = JSON.parse(data) as ChoicePayload;
                    } catch {
                        throw new AppError(
                            502,
                            'LLM_UPSTREAM',
                            '模型返回了无法解析的数据，请重试。'
                        );
                    }

                    if (payload.error?.message) {
                        throw new AppError(
                            502,
                            'LLM_UPSTREAM',
                            '模型服务暂时不可用，请稍后重试。'
                        );
                    }

                    if (payload.model) model = payload.model;
                    if (payload.choices?.[0]?.finish_reason) completed = true;
                    usage = mapUsage(payload.usage) ?? usage;

                    const text = payload.choices?.[0]?.delta?.content ?? '';
                    if (text) {
                        content += text;
                        yield { type: 'delta', text } satisfies LlmStreamEvent;
                    }
                }
            } catch (error) {
                if (error instanceof AppError) throw error;
                throw mapTransportError(error, options?.signal);
            }

            if (!completed || !content.trim()) {
                throw new AppError(
                    502,
                    'LLM_EMPTY',
                    '模型没有返回有效内容，请重试。'
                );
            }

            yield { type: 'done', model, usage } satisfies LlmStreamEvent;
        },
    };
}

async function complete(
    config: OpenAiProviderConfig,
    fetchImpl: ChatFetch,
    messages: ChatMessage[],
    stream: boolean,
    options?: LlmRequestOptions
): Promise<LlmChatResult> {
    requireApiKey(config.apiKey);
    const signal = combineSignal(options?.signal, config.timeoutMs);

    let response: Response;
    try {
        response = await fetchImpl(completionsUrl(config.baseUrl), {
            method: 'POST',
            redirect: 'error',
            headers: headers(config.apiKey),
            body: JSON.stringify(body(config, messages, stream, options)),
            signal,
        });
    } catch (error) {
        throw mapTransportError(error, options?.signal);
    }

    if (!response.ok) {
        throw await mapHttpError(response);
    }

    let payload: ChoicePayload;
    try {
        payload = (await response.json()) as ChoicePayload;
    } catch (error) {
        if (signal.aborted) throw mapTransportError(error, options?.signal);
        throw new AppError(502, 'LLM_UPSTREAM', '模型返回了无法解析的数据，请重试。');
    }

    if (!payload || typeof payload.choices?.[0]?.message?.content !== 'string') {
        throw new AppError(502, 'LLM_UPSTREAM', '模型返回了无效的数据，请重试。');
    }

    return {
        content: payload.choices?.[0]?.message?.content ?? '',
        model: payload.model ?? config.model,
        usage: mapUsage(payload.usage),
    };
}

function requireApiKey(apiKey: string) {
    if (!apiKey.trim()) {
        throw new AppError(
            503,
            'LLM_NOT_CONFIGURED',
            '服务器尚未配置模型密钥，暂时无法回答。请联系管理员。'
        );
    }
}

function headers(apiKey: string) {
    return {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
    };
}

function body(
    config: OpenAiProviderConfig,
    messages: ChatMessage[],
    stream: boolean,
    options?: LlmRequestOptions
) {
    return {
        model: config.model,
        messages,
        stream,
        max_tokens: Math.min(options?.maxTokens ?? config.maxOutputTokens, config.maxOutputTokens),
        ...(stream ? { stream_options: { include_usage: true } } : {}),
    };
}

export function completionsUrl(baseUrl: string) {
    const trimmed = baseUrl.replace(/\/+$/, '');
    if (trimmed.endsWith('/chat/completions')) return trimmed;
    return `${trimmed}/chat/completions`;
}

function mapUsage(usage: ChoicePayload['usage']): LlmUsage | undefined {
    if (!usage) return undefined;
    return {
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
    };
}

function combineSignal(userSignal: AbortSignal | undefined, timeoutMs: number) {
    const timeout = AbortSignal.timeout(timeoutMs);
    if (!userSignal) return timeout;
    return AbortSignal.any([userSignal, timeout]);
}

function mapTransportError(error: unknown, userSignal?: AbortSignal) {
    if (userSignal?.aborted) {
        return new AppError(499, 'LLM_ABORTED', '已停止生成。');
    }
    if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
    ) {
        return new AppError(
            504,
            'LLM_TIMEOUT',
            '模型响应超时，请稍后重试。'
        );
    }
    return new AppError(502, 'LLM_UPSTREAM', '无法连接模型服务，请稍后重试。');
}

async function mapHttpError(response: Response) {
    if (response.status === 401 || response.status === 403) {
        return new AppError(
            502,
            'LLM_AUTH',
            '模型服务拒绝了服务器凭证，请联系管理员检查配置。'
        );
    }
    if (response.status === 429) {
        return new AppError(
            429,
            'LLM_RATE_LIMITED',
            '模型服务繁忙，请稍后再试。'
        );
    }
    return new AppError(502, 'LLM_UPSTREAM', '模型服务暂时不可用，请稍后重试。');
}
