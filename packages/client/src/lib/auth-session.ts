import { createContext, useContext } from 'react';

export type AuthSession = { user: { id: string; username: string }; busy: boolean; logout: () => Promise<void> };
export const AuthSessionContext = createContext<AuthSession | null>(null);
export function useAuthSession() {
    const session = useContext(AuthSessionContext);
    if (!session) throw new Error('学习工作台需要登录。');
    return session;
}
