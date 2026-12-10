import { z } from 'zod';
import { subjectIds, resourceTypes, learningStages, materialTypes, englishScopes, validModule } from '../../shared/library';

const text = z.string().trim().min(1).max(800);
const resourceSchema = z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,79}$/), subject: z.enum(subjectIds),
    title: text, type: z.enum(resourceTypes), module: text,
    stages: z.array(z.enum(learningStages)).min(1).refine((a) => new Set(a).size === a.length),
    description: text, source: text,
    url: z.url().refine((input) => { try { const url = new URL(input); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; } }, '仅允许无凭据的 HTTP/HTTPS 链接'),
    teacher: text.optional(), materialType: z.enum(materialTypes).optional(),
    tags: z.array(text).min(1).max(20), featured: z.boolean(), order: z.number().int().min(0),
    lastVerifiedDate: z.iso.date(), availability: text, published: z.boolean(),
    englishScope: z.enum(englishScopes).optional(), examYear: z.number().int().min(2000).max(2100).nullable().optional(),
}).strict().superRefine((item, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', message, path: [path] });
    if (!validModule(item.subject, item.module)) issue('module', '知识模块与学科不匹配');
    if (item.type === '视频课程' && !item.teacher) issue('teacher', '课程必须注明老师或 UP 主');
    if (item.type === '免费资料' && !item.materialType) issue('materialType', '资料必须注明资料类型');
    if (item.subject === 'english' ? !item.englishScope : item.englishScope !== undefined) issue('englishScope', '英语资源必须注明范围，其他学科不得填写');
    if (item.subject !== 'politics' && item.examYear !== undefined) issue('examYear', '只有政治资源可填写适用考试年份');
});
export type Resource = z.infer<typeof resourceSchema>;
export function validateResources(input: unknown): Resource[] {
    return z.array(resourceSchema).superRefine((items, ctx) => {
        const seen = new Set<string>();
        items.forEach((item, index) => {
            if (seen.has(item.id)) ctx.addIssue({ code: 'custom', message: `资源 ID 重复：${item.id}`, path: [index, 'id'] });
            seen.add(item.id);
        });
    }).parse(input);
}
