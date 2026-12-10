import { expect, test } from 'bun:test';
import { defaultView, readLibraryView, writeLibrarySearch } from '../src/lib/library-state';
import { readWorkspacePage, writeWorkspaceSearch, workspacePages } from '../src/lib/workspace-navigation';

test('workspace refresh restores the explicit page rather than stale library filters', () => {
    expect(readWorkspacePage('')).toBe('home');
    expect(readWorkspacePage('?libSubject=english')).toBe('library');
    expect(readWorkspacePage('?page=study&libSubject=english')).toBe('study');
    expect(readWorkspacePage('?page=mistakes&libSubject=math')).toBe('mistakes');
    expect(readWorkspacePage('?page=unknown&libSubject=math')).toBe('home');
    for (const page of workspacePages) expect(readWorkspacePage(writeWorkspaceSearch('?libSubject=english', page))).toBe(page);
});

test('leaving the library removes only its filters; library links and unrelated URL state remain valid', () => {
    const source = '?page=library&libSubject=english&libQ=翻译&libModule=翻译&libType=视频课程&libStage=基础&libScope=通用&libYear=2027&libFavorites=1&other=keep';
    const study = new URLSearchParams(writeWorkspaceSearch(source, 'study'));
    expect(study.get('page')).toBe('study'); expect(study.get('other')).toBe('keep');
    expect([...study.keys()].some((key) => key.startsWith('lib'))).toBe(false);
    const library = writeWorkspaceSearch(source, 'library');
    expect(new URLSearchParams(library).get('libQ')).toBe('翻译');
    const changed = writeLibrarySearch(library, { ...defaultView('math'), q: '极限' });
    expect(readWorkspacePage(changed)).toBe('library');
    expect(readLibraryView(changed).q).toBe('极限');
});

test('defaults to math, restores a remembered subject and gives explicit URL state priority', () => {
    expect(readLibraryView('').subject).toBe('math');
    expect(readLibraryView('', 'english').subject).toBe('english');
    expect(readLibraryView('?libSubject=politics', 'english').subject).toBe('politics');
    expect(readLibraryView('?libSubject=invalid', 'english').subject).toBe('math');
    expect(readLibraryView('?other=abc', 'politics').subject).toBe('politics');
});
test('round-trips shareable filters without changing unrelated query parameters', () => {
    const view = { ...defaultView('english', true), q: '田静 long sentences', module: '语法与长难句', type: '视频课程', stage: '强化', englishScope: '英语二' };
    const search = writeLibrarySearch('?other=keep&libYear=2025', view);
    expect(readLibraryView(search)).toEqual(view);
    expect(new URLSearchParams(search).get('other')).toBe('keep');
    expect(new URLSearchParams(search).has('libYear')).toBe(false);
    expect(readLibraryView(writeLibrarySearch('', { ...defaultView('politics'), examYear: '通用' })).examYear).toBe('通用');
});
test('invalid/cross-subject state safely falls back and subject switches/reset clear filters but retain favorite scope', () => {
    const view = readLibraryView('?libSubject=math&libModule=词汇&libScope=英语一&libYear=bad&libType=bad&libStage=bad&libFavorites=1');
    expect(view).toEqual(defaultView('math', true));
    expect(readLibraryView('?libSubject=politics&libYear=2026.5').examYear).toBe('');
    expect(readLibraryView('?libSubject=english&libScope=英语三').englishScope).toBe('');
    expect(readLibraryView('?libQ=' + 'a'.repeat(200)).q).toHaveLength(160);
    expect(defaultView('politics', view.favorites)).toEqual({ subject: 'politics', favorites: true, q: '', module: '', stage: '', type: '', englishScope: '', examYear: '' });
});
