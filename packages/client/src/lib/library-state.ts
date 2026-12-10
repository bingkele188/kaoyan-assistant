import { isSubject, validModule, validYear, resourceTypes, learningStages, englishScopes } from '../../../shared/library';
import type { Subject } from '../../../shared/library';

export type LibraryView = { subject: Subject; q: string; module: string; type: string; stage: string; englishScope: string; examYear: string; favorites: boolean };
export const librarySubjectStorage = 'kaoyan-library-subject';
export function defaultView(subject: Subject = 'math', favorites = false): LibraryView {
    return { subject, favorites, q: '', module: '', type: '', stage: '', englishScope: '', examYear: '' };
}
const fields = { subject: 'libSubject', q: 'libQ', module: 'libModule', type: 'libType', stage: 'libStage', englishScope: 'libScope', examYear: 'libYear', favorites: 'libFavorites' } as const;
export function clearLibrarySearch(search: string) {
    const params = new URLSearchParams(search);
    for (const name of Object.values(fields)) params.delete(name);
    return params.toString();
}
const includes = (values: readonly string[], input: string) => values.includes(input) ? input : '';
export function readLibraryView(search: string, remembered?: string | null): LibraryView {
    const params = new URLSearchParams(search);
    const hasView = Object.values(fields).some((name) => params.has(name));
    const candidate = hasView ? params.get(fields.subject) ?? 'math' : remembered;
    const subject = isSubject(candidate) ? candidate : 'math';
    const view = defaultView(subject, params.get(fields.favorites) === '1');
    view.q = (params.get(fields.q) || '').slice(0, 160);
    const module = params.get(fields.module) || '';
    view.module = validModule(subject, module) ? module : '';
    view.type = includes(resourceTypes, params.get(fields.type) || '');
    view.stage = includes(learningStages, params.get(fields.stage) || '');
    if (subject === 'english') view.englishScope = includes(englishScopes, params.get(fields.englishScope) || '');
    if (subject === 'politics') { const year = params.get(fields.examYear) || ''; view.examYear = validYear(year) ? year : ''; }
    return view;
}
export function writeLibrarySearch(search: string, view: LibraryView) {
    const params = new URLSearchParams(search);
    for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
        const value = field === 'favorites' ? (view.favorites ? '1' : '') : view[field];
        if (value) params.set(fields[field], String(value)); else params.delete(fields[field]);
    }
    return `?${params.toString()}`;
}
