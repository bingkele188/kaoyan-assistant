import type { Request, Response } from 'express';
import { z } from 'zod';
import { readEnv } from '../config/env';
import { AppError, redactSecrets } from '../errors/app-error';
import { chatService } from '../services/chat.service';

const maxInputChars = readEnv().MAX_INPUT_CHARS;

const chatSchema = z.object({
    prompt: z
        .string()
        .trim()
        .min(1, '请输入问题。')
        .max(maxInputChars, `问题过长，最多 ${maxInputChars} 个字符。`),
    conversationId: z.uuid('会话标识无效。'),
});

export const chatController = {
    async sendMessage(req: Request, res: Response) {
        const parseResult = chatSchema.safeParse(req.body);
        if (!parseResult.success) {
            const message =
                parseResult.error.issues[0]?.message ?? '请求参数不正确。';
            res.status(400).json({
                error: { code: 'VALIDATION_ERROR', message },
            });
            return;
        }

        try {
            const response = await chatService.sendMessage(parseResult.data);
            res.json({ message: response.message });
        } catch (error) {
            if (error instanceof AppError) {
                res.status(error.status).json({
                    error: { code: error.code, message: error.message },
                });
                return;
            }

            const detail =
                error instanceof Error ? redactSecrets(error.message) : 'unknown';
            console.error(`chat failed: ${detail}`);
            res.status(500).json({
                error: {
                    code: 'INTERNAL',
                    message: '生成回答失败，请稍后重试。',
                },
            });
        }
    },
};
