export class AppError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.name = 'AppError';
        this.status = status;
        this.code = code;
    }
}

export function redactSecrets(text: string) {
    return text.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
}
