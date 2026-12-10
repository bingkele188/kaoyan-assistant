import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type PromptContext = {
    subject?: string;
    mode?: string;
    foundation?: string;
};

const promptPath = join(import.meta.dir, 'kaoyan-assistant.txt');

export function loadKaoyanPrompt() {
    return readFileSync(promptPath, 'utf8').trim();
}

export function buildKaoyanSystemPrompt(context: PromptContext = {}) {
    const sections = [loadKaoyanPrompt()];

    if (context.subject?.trim()) {
        sections.push(`当前科目：${context.subject.trim()}`);
    }
    if (context.mode?.trim()) {
        sections.push(`当前模式：${context.mode.trim()}`);
    }
    if (context.foundation?.trim()) {
        sections.push(`用户当前基础：${context.foundation.trim()}`);
    }

    return sections.join('\n\n');
}
