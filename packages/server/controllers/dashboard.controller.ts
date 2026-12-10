import { Router } from 'express';
import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { createDashboardService } from '../services/dashboard.service';
import { AppError } from '../errors/app-error';

export function dashboardRouter(db: Database) {
    const router = Router();
    const service = createDashboardService(db);
    router.get('/', (_req, res) => res.json(service.summary(res.locals.user.id)));
    router.patch('/tasks/:planId/:taskId', (req, res) => {
        const input = z.object({ planId: z.uuid(), taskId: z.uuid(), completed: z.boolean() }).safeParse({ ...req.params, completed: req.body?.completed });
        if (!input.success) throw new AppError(400, 'INVALID_INPUT', '任务标识或完成状态无效。');
        res.json(service.completeTask(res.locals.user.id, input.data.planId, input.data.taskId, input.data.completed));
    });
    return router;
}
