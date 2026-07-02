import {
    checkTaskTitleSpec,
    createTaskSpec,
    getTaskByIdSpec,
    getTasksByProcessSpec,
    updateTaskSpec,
} from "@lms/shared/spec/task.spec";
import { and, count, eq, inArray, sum } from "drizzle-orm";

import { db } from "../db/client.ts";
import { questions } from "../db/schema/content_questions.ts";
import { taskQuestions } from "../db/schema/jointables.ts";
import { tasks } from "../db/schema/tasks_assignments_courses.ts";
import { processes } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

export const taskAPI = new SafeOpenAPIHono();

// ── Helpers ─────────────────────────────────────────────

async function getTaskQuestionIds(taskId: string): Promise<string[]> {
    const rows = await db
        .select({ questionId: taskQuestions.questionId })
        .from(taskQuestions)
        .where(eq(taskQuestions.taskId, taskId))
        .orderBy(taskQuestions.sortOrder);
    return rows.map(r => r.questionId);
}

async function getTaskQuestionIdsBatch(taskIds: string[]): Promise<Map<string, string[]>> {
    if (taskIds.length === 0) return new Map();
    const rows = await db
        .select({ taskId: taskQuestions.taskId, questionId: taskQuestions.questionId })
        .from(taskQuestions)
        .where(inArray(taskQuestions.taskId, taskIds))
        .orderBy(taskQuestions.sortOrder);
    const map = new Map<string, string[]>();
    for (const r of rows) {
        const list = map.get(r.taskId) ?? [];
        list.push(r.questionId);
        map.set(r.taskId, list);
    }
    return map;
}

function mapTask(row: typeof tasks.$inferSelect, questionIds: string[]) {
    return {
        id: row.id,
        title: row.title,
        type: row.type,
        processId: row.processId,
        description: row.description ?? undefined,
        dueDate: row.dueDate ?? undefined,
        maxAttempts: row.maxAttempts ?? undefined,
        duration: row.duration ?? undefined,
        passingPercentage: row.passingPercentage ?? undefined,
        maxMarks: row.maxMarks ?? undefined,
        numEasy: row.numEasy ?? undefined,
        numMedium: row.numMedium ?? undefined,
        numHard: row.numHard ?? undefined,
        status: row.status,
        questions: questionIds,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

// ── Create Task ─────────────────────────────────────────

const createTaskHandler: SafeRouteHandler<typeof createTaskSpec> = async c => {
    const body = c.req.valid("json");

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const validQuestions = await db
        .select({ id: questions.id })
        .from(questions)
        .where(and(eq(questions.processId, body.processId), inArray(questions.id, body.questions)));

    if (validQuestions.length !== body.questions.length) {
        return c.json({ message: "One or more questions do not exist or do not belong to this process" }, 422);
    }

    const [maxMarksRow] = await db
        .select({ total: sum(questions.maxMarks) })
        .from(questions)
        .where(inArray(questions.id, body.questions));
    const maxMarks = maxMarksRow?.total ? Number(maxMarksRow.total) : null;

    if (body.type === "Randomized Quiz") {
        const numEasy = body.numEasy ?? 0;
        const numMedium = body.numMedium ?? 0;
        const numHard = body.numHard ?? 0;
        const maxAttempts = body.maxAttempts ?? 3;

        if (numEasy + numMedium + numHard === 0) {
            return c.json(
                { message: "Randomized quizzes require at least one of numEasy, numMedium, or numHard" },
                422,
            );
        }

        const difficultyCounts = await db
            .select({ difficulty: questions.difficulty, count: count() })
            .from(questions)
            .where(and(eq(questions.processId, body.processId), inArray(questions.id, body.questions)))
            .groupBy(questions.difficulty);

        const counts = new Map(difficultyCounts.map(r => [r.difficulty, r.count]));
        if ((counts.get("Beginner") ?? 0) < numEasy * maxAttempts) {
            return c.json(
                {
                    message: `Not enough easy questions. Need ${numEasy * maxAttempts}, have ${counts.get("Beginner") ?? 0}`,
                },
                422,
            );
        }
        if ((counts.get("Intermediate") ?? 0) < numMedium * maxAttempts) {
            return c.json(
                {
                    message: `Not enough medium questions. Need ${numMedium * maxAttempts}, have ${counts.get("Intermediate") ?? 0}`,
                },
                422,
            );
        }
        if ((counts.get("Advanced") ?? 0) < numHard * maxAttempts) {
            return c.json(
                {
                    message: `Not enough hard questions. Need ${numHard * maxAttempts}, have ${counts.get("Advanced") ?? 0}`,
                },
                422,
            );
        }
    }

    const [task] = await db
        .insert(tasks)
        .values({
            title: body.title,
            type: body.type,
            processId: body.processId,
            description: body.description,
            dueDate: body.dueDate,
            maxAttempts: body.maxAttempts,
            duration: body.duration,
            passingPercentage: body.passingPercentage,
            maxMarks: body.type === "Randomized Quiz" ? null : maxMarks,
            numEasy: body.numEasy,
            numMedium: body.numMedium,
            numHard: body.numHard,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        })
        .returning();

    await db
        .insert(taskQuestions)
        .values(body.questions.map((questionId, i) => ({ taskId: task.id, questionId, sortOrder: i })));

    return c.json(mapTask(task, body.questions), 201);
};

taskAPI.safeOpenapi(createTaskSpec, createTaskHandler);

// ── Update Task ─────────────────────────────────────────

const protectedFields = ["type", "questions", "passingPercentage"] as const;

const updateTaskHandler: SafeRouteHandler<typeof updateTaskSpec> = async c => {
    const { task_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(tasks).where(eq(tasks.id, task_id)).limit(1);
    if (!existing) return c.json({ message: "Task not found" }, 404);

    if (existing.status !== "Draft") {
        const touchedProtected = protectedFields.some(f => f in body && body[f] !== undefined);
        if (touchedProtected) {
            return c.json({ message: "Cannot modify protected fields on a non-Draft task" }, 422);
        }
    }

    if (body.questions) {
        const validQuestions = await db
            .select({ id: questions.id })
            .from(questions)
            .where(and(eq(questions.processId, existing.processId), inArray(questions.id, body.questions)));

        if (validQuestions.length !== body.questions.length) {
            return c.json({ message: "One or more questions do not exist or do not belong to this process" }, 422);
        }
    }

    let computedMaxMarks: number | null | undefined;
    if (body.questions) {
        const [maxMarksRow] = await db
            .select({ total: sum(questions.maxMarks) })
            .from(questions)
            .where(inArray(questions.id, body.questions));
        computedMaxMarks = maxMarksRow?.total ? Number(maxMarksRow.total) : null;
    }

    const effectiveType = body.type ?? existing.type;
    if (effectiveType === "Randomized Quiz") {
        const numEasy = body.numEasy ?? existing.numEasy ?? 0;
        const numMedium = body.numMedium ?? existing.numMedium ?? 0;
        const numHard = body.numHard ?? existing.numHard ?? 0;
        const maxAttempts = body.maxAttempts ?? existing.maxAttempts ?? 3;

        if (numEasy + numMedium + numHard === 0) {
            return c.json(
                { message: "Randomized quizzes require at least one of numEasy, numMedium, or numHard" },
                422,
            );
        }

        const questionIds = body.questions ?? (await getTaskQuestionIds(task_id));
        const difficultyCounts = await db
            .select({ difficulty: questions.difficulty, count: count() })
            .from(questions)
            .where(and(eq(questions.processId, existing.processId), inArray(questions.id, questionIds)))
            .groupBy(questions.difficulty);

        const counts = new Map(difficultyCounts.map(r => [r.difficulty, r.count]));
        if ((counts.get("Beginner") ?? 0) < numEasy * maxAttempts) {
            return c.json(
                {
                    message: `Not enough easy questions. Need ${numEasy * maxAttempts}, have ${counts.get("Beginner") ?? 0}`,
                },
                422,
            );
        }
        if ((counts.get("Intermediate") ?? 0) < numMedium * maxAttempts) {
            return c.json(
                {
                    message: `Not enough medium questions. Need ${numMedium * maxAttempts}, have ${counts.get("Intermediate") ?? 0}`,
                },
                422,
            );
        }
        if ((counts.get("Advanced") ?? 0) < numHard * maxAttempts) {
            return c.json(
                {
                    message: `Not enough hard questions. Need ${numHard * maxAttempts}, have ${counts.get("Advanced") ?? 0}`,
                },
                422,
            );
        }

        computedMaxMarks = null;
    }

    const { questions: _questions, ...taskFields } = body;
    const [updated] = await db
        .update(tasks)
        .set({
            ...taskFields,
            ...(computedMaxMarks !== undefined ? { maxMarks: computedMaxMarks } : {}),
            updatedBy: c.get("userId"),
        })
        .where(eq(tasks.id, task_id))
        .returning();

    if (body.questions) {
        await db.delete(taskQuestions).where(eq(taskQuestions.taskId, task_id));
        await db
            .insert(taskQuestions)
            .values(body.questions.map((questionId, i) => ({ taskId: task_id, questionId, sortOrder: i })));
    }

    const questionIds = await getTaskQuestionIds(task_id);
    return c.json(mapTask(updated, questionIds), 200);
};

taskAPI.safeOpenapi(updateTaskSpec, updateTaskHandler);

// ── Get Tasks By Process ────────────────────────────────

const getTasksByProcessHandler: SafeRouteHandler<typeof getTasksByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const conditions = and(
        eq(tasks.processId, process_id),
        query.type ? eq(tasks.type, query.type) : undefined,
        query.status ? eq(tasks.status, query.status) : undefined,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const result = await db.select().from(tasks).where(conditions).limit(limit).offset(offset);
    const questionsMap = await getTaskQuestionIdsBatch(result.map(t => t.id));

    return c.json(
        result.map(t => mapTask(t, questionsMap.get(t.id) ?? [])),
        200,
    );
};

taskAPI.safeOpenapi(getTasksByProcessSpec, getTasksByProcessHandler);

// ── Get Task By ID ──────────────────────────────────────

const getTaskByIdHandler: SafeRouteHandler<typeof getTaskByIdSpec> = async c => {
    const { task_id } = c.req.valid("param");

    const [task] = await db.select().from(tasks).where(eq(tasks.id, task_id)).limit(1);
    if (!task) return c.json({ message: "Task not found" }, 404);

    const questionIds = await getTaskQuestionIds(task_id);
    return c.json(mapTask(task, questionIds), 200);
};

taskAPI.safeOpenapi(getTaskByIdSpec, getTaskByIdHandler);

// ── Check Title Availability ────────────────────────────

const checkTaskTitleHandler: SafeRouteHandler<typeof checkTaskTitleSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const { title } = c.req.valid("query");

    const existing = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.processId, process_id), eq(tasks.title, title)))
        .limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

taskAPI.safeOpenapi(checkTaskTitleSpec, checkTaskTitleHandler);
