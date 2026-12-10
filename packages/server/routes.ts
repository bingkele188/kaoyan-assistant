import express from 'express';
import type { Request, Response } from 'express';

const router = express.Router();

router.get('/', (req: Request, res: Response) => {
    res.send('hello world!');
});

router.get('/api/hello', (req: Request, res: Response) => {
    res.json({ message: 'hello world!' });
});

// Business routes are registered by app.ts with authentication middleware.

export default router;
