import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const envSchema = z.object({
    PORT: z.coerce.number().int().positive().max(65535).default(3000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
    LLM_PROVIDER: z.enum(['openai', 'mock']).default('openai'),
    LLM_API_KEY: z.string().default(''),
    LLM_BASE_URL: z.string().url().refine((value) => {
        const url = new URL(value);
        return !url.username && !url.password && !url.search && !url.hash &&
            (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
    }, '请使用 HTTPS 地址，本地模拟服务允许 HTTP。').default('https://api.deepseek.com'),
    LLM_MODEL: z.string().min(1).default('deepseek-flash'),
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(300_000).default(60_000),
    DAILY_REQUEST_LIMIT: z.coerce.number().int().positive().default(50),
    MAX_CONCURRENT_REQUESTS: z.coerce.number().int().positive().max(50).default(4),
    MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().max(8192).default(2000),
    MAX_INPUT_CHARS: z.coerce.number().int().positive().max(20_000).default(4000),
});

export type AppEnv = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
    const parsed = envSchema.safeParse({
        PORT: source.PORT || undefined,
        TRUST_PROXY_HOPS: source.TRUST_PROXY_HOPS || undefined,
        LLM_PROVIDER: source.LLM_PROVIDER || undefined,
        LLM_API_KEY: source.LLM_API_KEY?.trim() ?? '',
        LLM_BASE_URL: source.LLM_BASE_URL?.trim() || undefined,
        LLM_MODEL: source.LLM_MODEL?.trim() || undefined,
        LLM_TIMEOUT_MS: source.LLM_TIMEOUT_MS || undefined,
        DAILY_REQUEST_LIMIT: source.DAILY_REQUEST_LIMIT || undefined,
        MAX_CONCURRENT_REQUESTS: source.MAX_CONCURRENT_REQUESTS || undefined,
        MAX_OUTPUT_TOKENS: source.MAX_OUTPUT_TOKENS || undefined,
        MAX_INPUT_CHARS: source.MAX_INPUT_CHARS || undefined,
    });

    if (!parsed.success) {
        const message = parsed.error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ');
        throw new Error(`环境变量无效：${message}`);
    }

    return parsed.data;
}
