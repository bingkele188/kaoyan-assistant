import { clearLibrarySearch } from './library-state';

export const workspacePages = ['home', 'chat', 'study', 'mistakes', 'library'] as const;
export type WorkspacePage = typeof workspacePages[number];
export function isWorkspacePage(value: string | null): value is WorkspacePage {
    return workspacePages.some((page) => page === value);
}
export function readWorkspacePage(search: string): WorkspacePage {
    const params = new URLSearchParams(search);
    const page = params.get('page');
    if (params.has('page')) return isWorkspacePage(page) ? page : 'home';
    // Preserve previously shared library URLs, but explicit page always wins.
    return params.has('libSubject') ? 'library' : 'home';
}
export function writeWorkspaceSearch(search: string, page: WorkspacePage) {
    const params = new URLSearchParams(page === 'library' ? search : clearLibrarySearch(search));
    params.set('page', page);
    return `?${params.toString()}`;
}
