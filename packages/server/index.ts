import { readEnv } from './config/env';
import { createApp } from './app';
import { openDatabase } from './database/database';

const env = readEnv();
const db = openDatabase();
const app = createApp(db, { production: process.env.NODE_ENV === 'production', origin: process.env.APP_ORIGIN });

const server = app.listen(env.PORT, () => {
    const ready = env.LLM_PROVIDER === 'mock' || env.LLM_API_KEY.length > 0;
    console.log(`Server is running on http://localhost:${env.PORT}`);
    console.log(
        `LLM provider=${env.LLM_PROVIDER} model=${env.LLM_MODEL} ready=${ready}`
    );
    if (!ready) {
        console.log(
            'LLM API key is missing. Chat requests will fail until LLM_API_KEY is set or LLM_PROVIDER=mock.'
        );
    }
});

let stopping = false;
function shutdown() {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => { server.closeAllConnections(); }, 10000);
    deadline.unref();
    server.close(() => { clearTimeout(deadline); db.close(); process.exit(0); });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
