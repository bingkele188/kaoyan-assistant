import type { Database } from 'bun:sqlite';
import { resources } from '../catalog';
import { validateResources } from '../catalog/resource-types';
import type { Resource } from '../catalog/resource-types';
import type { Subject } from '../../shared/library';
import { AppError } from '../errors/app-error';

export type ResourceQuery = { subject?: Subject; q?: string; module?: string; type?: string; stage?: string; favorites?: boolean; englishScope?: string; examYear?: string };
export function createLibraryService(db: Database, input: Resource[] = resources) {
    // Fail at startup rather than publishing an invalid catalog.
    const catalog = validateResources(input);
    return {
        list(userId: string, query: ResourceQuery = {}) {
            const favorites = new Set((db.query('SELECT resource_id FROM resource_favorites WHERE user_id = ?').all(userId) as { resource_id: string }[]).map((r) => r.resource_id));
            const terms = (query.q || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
            const subject = query.subject ?? 'math';
            const visible = catalog.filter((r) => r.published && r.subject === subject);
            const resources = visible.filter((r) => {
                const search = [r.title, r.teacher || '', r.description, ...r.tags].join(' ').toLocaleLowerCase();
                return (!query.module || r.module === query.module) && (!query.type || r.type === query.type)
                    && (!query.stage || r.stages.some((s) => s === query.stage))
                    && (!query.englishScope || r.englishScope === query.englishScope || (query.englishScope !== '通用' && r.englishScope === '通用'))
                    && (!query.examYear || (query.examYear === '通用' ? r.examYear == null : r.examYear === Number(query.examYear)))
                    && (!query.favorites || favorites.has(r.id)) && terms.every((term) => search.includes(term));
            }).sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order || a.id.localeCompare(b.id))
                .map((r) => ({ ...r, favorite: favorites.has(r.id) }));
            return { subject, resources, total: resources.length, catalogTotal: visible.length, favoriteTotal: visible.filter((r) => favorites.has(r.id)).length,
                examYears: [...new Set(visible.flatMap((r) => r.examYear == null ? [] : [r.examYear]))].sort((a, b) => b - a) };
        },
        favorite(userId: string, resourceId: string) {
            if (!catalog.some((r) => r.id === resourceId && r.published)) throw new AppError(404, 'RESOURCE_NOT_FOUND', '资料不存在或已下架。');
            db.query('INSERT OR IGNORE INTO resource_favorites (user_id, resource_id, created_at) VALUES (?, ?, ?)').run(userId, resourceId, Date.now());
        },
        unfavorite(userId: string, resourceId: string) {
            // Also allow deleting a withdrawn favorite; never touch other owners.
            db.query('DELETE FROM resource_favorites WHERE user_id = ? AND resource_id = ?').run(userId, resourceId);
        },
    };
}
