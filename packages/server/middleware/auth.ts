import type { Request, Response, NextFunction } from 'express';
import type { createAuthService } from '../services/auth.service';
import { SESSION_AGE } from '../services/auth.service';
import { AppError } from '../errors/app-error';

export const COOKIE_NAME = 'kaoyan_session';
export function sessionToken(req: Request) {
    return req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
}
export function sessionCookie(token: string, production: boolean) {
    return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_AGE / 1000 : 0}${production ? '; Secure' : ''}`;
}
export function requireAuth(auth: ReturnType<typeof createAuthService>) {
    return (req: Request, res: Response, next: NextFunction) => {
        const user = auth.current(sessionToken(req));
        if (!user) return next(new AppError(401, 'UNAUTHORIZED', '请先登录。'));
        res.locals.user = user;
        next();
    };
}
export function sameOrigin(allowedOrigin?: string) {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
        const origin = req.get('origin');
        const expected = allowedOrigin || `${req.protocol}://${req.get('host')}`;
        if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== expected)) return next(new AppError(403, 'ORIGIN_REJECTED', '请求来源无效，请从本站重试。'));
        // DELETE has no request body in the UI; it is not a browser simple
        // request and still passes the Origin / Fetch Metadata checks above.
        if (req.method !== 'DELETE' && !req.is('application/json')) return next(new AppError(415, 'JSON_REQUIRED', '请求必须使用 JSON 格式。'));
        next();
    };
}
