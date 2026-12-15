import type { AssignmentSchema, createMetaAssignmentSchema } from "@lms/shared/spec/assignment.spec";
import {
    assignTraineesSpec,
    createAssignmentSpec,
    getAssignmentByIdSpec,
    getAssignmentsByProcessSpec,
    getAssignmentsByUserSpec,
    reassignAssignmentSpec,
    startAssignmentSpec,
    submitAssignmentSpec,
} from "@lms/shared/spec/assignment.spec";
import type { AttemptSchema, MetaAssignmentSchema } from "@lms/shared/spec/common";
import { and, desc, eq, ilike, inArray, max } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { contents, questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import { assignments, attempts, metaAssignments, tasks } from "../db/schema/tasks_assignments_courses.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

export const assignmentAPI = new SafeOpenAPIHono();

// # Helpers

type AssignmentWithMeta = typeof assignments.$inferSelect & { metaAssignment: typeof metaAssignments.$inferSelect };

export function mapMetaAssignment(meta: typeof metaAssignments.$inferSelect): z.infer<typeof MetaAssignmentSchema> {
    return {
        id: meta.id,
        type: meta.type,
        taskId: meta.taskId ?? undefined,
        contentId: meta.contentId ?? undefined,
        title: meta.title ?? undefined,
        maxAttempts: meta.maxAttempts,
        passingPercentage: meta.passingPercentage ?? undefined,
        isPractice: meta.isPractice,
        dueDate: meta.dueDate.toISOString(),
    };
}

function mapAssignment(row: AssignmentWithMeta): z.infer<typeof AssignmentSchema> {
    const { metaAssignment, ...assignment } = row;
    return {
        id: assignment.id,
        traineeId: assignment.traineeId,
        processId: assignment.processId,
        metaAssignment: mapMetaAssignment(metaAssignment),
        status: assignment.status,
        reassignedIndex: assignment.reassignedIndex,
        createdAt: assignment.createdAt.toISOString(),
        updatedAt: assignment.updatedAt.toISOString(),
    };
}

type MetaInsert = typeof metaAssignments.$inferInsert;

// Builds a meta_assignments insert row from the discriminated union create payload.
// Verifies the referenced task/content exists in the process. Returns 404 via the reject callback.
export async function buildMetaInsert(
    item: z.infer<typeof createMetaAssignmentSchema>,
    processId: string,
    dueDate: string,
    userId: string,
    reject: (msg: string) => void,
): Promise<MetaInsert | null> {
    const base = { processId, dueDate: new Date(dueDate), createdBy: userId, updatedBy: userId };
    if (item.type === "Task") {
        const [task] = await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(eq(tasks.id, item.taskId), eq(tasks.processId, processId)))
            .limit(1);
        if (!task) {
            reject("Task not found in this process");
            return null;
        }
        return {
            ...base,
            type: "Task",
            taskId: item.taskId,
            contentId: null,
            title: item.title ?? null,
            maxAttempts: item.maxAttempts,
            passingPercentage: item.passingPercentage,
            isPractice: item.isPractice,
        };
    }
    // Content
    const [content] = await db
        .select({ id: contents.id })
        .from(contents)
        .where(and(eq(contents.id, item.contentId), eq(contents.processId, processId)))
        .limit(1);
    if (!content) {
        reject("Content not found in this process");
        return null;
    }
    return {
        ...base,
        type: "Content",
        taskId: null,
        contentId: item.contentId,
        title: item.title ?? null,
        maxAttempts: 3,
        passingPercentage: null,
        isPractice: null,
    };
}

export function mapAttempt(row: typeof attempts.$inferSelect): z.infer<typeof AttemptSchema> {
    const base = {
        id: row.id,
        attemptNumber: row.attemptNumber,
        status: row.status,
        completedAt: row.completedAt ? row.completedAt.toISOString() : undefined,
        marks: row.marks,
        percentageScore: row.percentageScore ? Number(row.percentageScore) : undefined,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
    if (row.type === "Assignment") {
        return { ...base, type: "Assignment", assignmentId: row.assignmentId!, enrollmentId: null, itemId: null };
    }
    return { ...base, type: "CourseItem", assignmentId: null, enrollmentId: row.enrollmentId!, itemId: row.itemId! };
}

// # Create Assignment

const createAssignmentHandler: SafeRouteHandler<typeof createAssignmentSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), body.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const traineeRows = await db.select({ id: users.id }).from(users).where(inArray(users.id, body.traineeIds));
    if (traineeRows.length !== body.traineeIds.length) {
        return c.json({ message: "One or more trainees not found" }, 404);
    }

    let rejectMsg: string | null = null;
    const metaInsert = await buildMetaInsert(body, body.processId, body.dueDate, c.get("userId"), msg => {
        rejectMsg = msg;
    });
    if (!metaInsert) return c.json({ message: rejectMsg! }, 404);

    const [meta] = await db.insert(metaAssignments).values(metaInsert).returning();

    // Create one assignment row per trainee.
    const rows = await db
        .insert(assignments)
        .values(
            body.traineeIds.map(traineeId => ({
                metaAssignmentId: meta.id,
                traineeId,
                processId: body.processId,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        )
        .returning();

    // Merge with meta_assignment for the response.
    const result: AssignmentWithMeta[] = rows.map(row => ({ ...row, metaAssignment: meta }));
    return c.json(result.map(mapAssignment), 201);
};

assignmentAPI.safeOpenapi(createAssignmentSpec, createAssignmentHandler);

// # Get Assignments By User

const getAssignmentsByUserHandler: SafeRouteHandler<typeof getAssignmentsByUserSpec> = async c => {
    const { process_id, user_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "User or process not found" }, 404);

    const [user] = await db.select().from(users).where(eq(users.id, user_id)).limit(1);
    if (!user) return c.json({ message: "User or process not found" }, 404);

    const callerId = c.get("userId");
    if (user_id !== callerId && !(await isTrainerOrAdmin(callerId, process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const rows = await db
        .select({ assignment: assignments, metaAssignment: metaAssignments })
        .from(assignments)
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .where(
            and(
                eq(assignments.processId, process_id),
                eq(assignments.traineeId, user_id),
                query.status ? eq(assignments.status, query.status) : undefined,
                query.query ? ilike(metaAssignments.title, `%${query.query}%`) : undefined,
            ),
        )
        .limit(limit)
        .offset(offset);

    return c.json(
        rows.map(r => mapAssignment({ ...r.assignment, metaAssignment: r.metaAssignment })),
        200,
    );
};

assignmentAPI.safeOpenapi(getAssignmentsByUserSpec, getAssignmentsByUserHandler);

// # Get Assignments By Process

const getAssignmentsByProcessHandler: SafeRouteHandler<typeof getAssignmentsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const rows = await db
        .select({ assignment: assignments, metaAssignment: metaAssignments })
        .from(assignments)
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .where(
            and(
                eq(assignments.processId, process_id),
                query.meta_assignment_id ? eq(assignments.metaAssignmentId, query.meta_assignment_id) : undefined,
            ),
        );

    return c.json(
        rows.map(r => mapAssignment({ ...r.assignment, metaAssignment: r.metaAssignment })),
        200,
    );
};

assignmentAPI.safeOpenapi(getAssignmentsByProcessSpec, getAssignmentsByProcessHandler);

// # Get Assignment By ID

const getAssignmentByIdHandler: SafeRouteHandler<typeof getAssignmentByIdSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [row] = await db
        .select({ assignment: assignments, metaAssignment: metaAssignments })
        .from(assignments)
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .where(eq(assignments.id, assignment_id))
        .limit(1);
    if (!row) return c.json({ message: "Assignment not found" }, 404);

    const callerId = c.get("userId");
    if (row.assignment.traineeId !== callerId && !(await isTrainerOrAdmin(callerId, row.assignment.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    return c.json(mapAssignment({ ...row.assignment, metaAssignment: row.metaAssignment }), 200);
};

assignmentAPI.safeOpenapi(getAssignmentByIdSpec, getAssignmentByIdHandler);

// # Start Assignment

const startAssignmentHandler: SafeRouteHandler<typeof startAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [existing] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!existing) return c.json({ message: "Assignment not found" }, 404);

    if (existing.traineeId !== c.get("userId")) {
        return c.json({ message: "Not authorized" }, 403);
    }

    if (existing.status === "In Progress") {
        const [attempt] = await db
            .select()
            .from(attempts)
            .where(and(eq(attempts.assignmentId, existing.id), eq(attempts.status, "In Progress")))
            .limit(1);
        if (attempt) return c.json(mapAttempt(attempt), 200);
        // No incomplete attempt found despite In Progress status — fall through to create one.
    }

    const [meta] = await db
        .select()
        .from(metaAssignments)
        .where(eq(metaAssignments.id, existing.metaAssignmentId))
        .limit(1);

    const [maxAttemptRow] = await db
        .select({ latestAttempt: max(attempts.attemptNumber) })
        .from(attempts)
        .where(eq(attempts.assignmentId, assignment_id));
    const nextAttempt = (maxAttemptRow?.latestAttempt ?? 0) + 1;

    if (meta?.taskId) {
        if (nextAttempt > meta.maxAttempts) {
            return c.json({ message: `Maximum attempts (${meta.maxAttempts}) exceeded.` }, 422);
        }

        const [task] = await db.select().from(tasks).where(eq(tasks.id, meta.taskId)).limit(1);
        if (task?.type === "Randomized Quiz") {
            const pool = await db
                .select({ questionId: taskQuestions.questionId, difficulty: questions.difficulty })
                .from(taskQuestions)
                .innerJoin(questions, eq(taskQuestions.questionId, questions.id))
                .where(eq(taskQuestions.taskId, task.id));

            const byDifficulty = new Map<string, string[]>();
            for (const q of pool) {
                const list = byDifficulty.get(q.difficulty) ?? [];
                list.push(q.questionId);
                byDifficulty.set(q.difficulty, list);
            }

            const pick = (difficulty: string, count: number) => {
                const pool = byDifficulty.get(difficulty) ?? [];
                const shuffled = [...pool].sort(() => Math.random() - 0.5);
                return shuffled.slice(0, count);
            };

            const randQuestions = [
                ...pick("Beginner", task.numEasy ?? 0),
                ...pick("Intermediate", task.numMedium ?? 0),
                ...pick("Advanced", task.numHard ?? 0),
            ];

            const [attempt] = await db
                .insert(attempts)
                .values({
                    type: "Assignment",
                    assignmentId: assignment_id,
                    attemptNumber: nextAttempt,
                    status: "In Progress",
                    randQuestions,
                })
                .returning();

            await db
                .update(assignments)
                .set({ status: "In Progress", updatedBy: c.get("userId") })
                .where(eq(assignments.id, assignment_id));

            return c.json(mapAttempt(attempt), 200);
        }
    }

    const [attempt] = await db
        .insert(attempts)
        .values({ type: "Assignment", assignmentId: assignment_id, attemptNumber: nextAttempt, status: "In Progress" })
        .returning();

    await db
        .update(assignments)
        .set({ status: "In Progress", updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id));

    return c.json(mapAttempt(attempt), 200);
};

assignmentAPI.safeOpenapi(startAssignmentSpec, startAssignmentHandler);

// # Submit Assignment

const submitAssignmentHandler: SafeRouteHandler<typeof submitAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [row] = await db
        .select({ assignment: assignments, metaAssignment: metaAssignments })
        .from(assignments)
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .where(eq(assignments.id, assignment_id))
        .limit(1);
    if (!row) return c.json({ message: "Assignment not found" }, 404);

    if (row.assignment.traineeId !== c.get("userId")) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const { assignment, metaAssignment } = row;

    if (metaAssignment.type !== "Task" || !metaAssignment.taskId) {
        return c.json({ message: "Only task assignments can be submitted" }, 422);
    }
    if (assignment.status !== "In Progress") {
        return c.json({ message: "Assignment must be in progress to submit" }, 422);
    }

    const [task] = await db.select().from(tasks).where(eq(tasks.id, metaAssignment.taskId)).limit(1);
    if (!task || (task.type !== "Quiz" && task.type !== "Randomized Quiz")) {
        return c.json({ message: "Task must be a quiz type" }, 422);
    }

    // Find the latest incomplete attempt.
    const [attempt] = await db
        .select()
        .from(attempts)
        .where(and(eq(attempts.assignmentId, assignment_id), eq(attempts.status, "In Progress")))
        .orderBy(desc(attempts.attemptNumber))
        .limit(1);

    if (!attempt) {
        return c.json({ message: "No active attempt found. Call /start first." }, 422);
    }

    let questionIds: string[];
    if (attempt.randQuestions && attempt.randQuestions.length > 0) {
        questionIds = attempt.randQuestions;
    } else {
        const taskQuestionRows = await db
            .select({ questionId: taskQuestions.questionId })
            .from(taskQuestions)
            .where(eq(taskQuestions.taskId, task.id))
            .orderBy(taskQuestions.sortOrder);
        questionIds = taskQuestionRows.map(r => r.questionId);
    }

    const questionRows = await db.select().from(questions).where(inArray(questions.id, questionIds));
    const questionMap = new Map(questionRows.map(q => [q.id, q]));

    const optionRows = await db
        .select()
        .from(questionOptions)
        .where(inArray(questionOptions.questionId, questionIds))
        .orderBy(questionOptions.sortOrder);
    const optionsByQuestion = new Map<string, typeof optionRows>();
    for (const opt of optionRows) {
        const list = optionsByQuestion.get(opt.questionId) ?? [];
        list.push(opt);
        list.sort((a, b) => a.sortOrder - b.sortOrder);
        optionsByQuestion.set(opt.questionId, list);
    }

    let marks = 0;
    for (let i = 0; i < questionIds.length; i++) {
        const questionId = questionIds[i];
        const answer = body.answers[i];
        if (!answer || answer.questionId !== questionId) {
            return c.json({ message: `Answer at index ${i} does not match question ${questionId}` }, 422);
        }

        const question = questionMap.get(questionId);
        if (!question) continue;

        const options = optionsByQuestion.get(questionId) ?? [];
        const selectedIds = new Set(answer.selectedOptionIds);

        const correctIds = new Set(options.filter(o => o.isCorrect).map(o => o.id));
        if (selectedIds.size === correctIds.size && [...selectedIds].every(id => correctIds.has(id))) {
            marks += question.maxMarks;
        }
    }

    const maxMarks = task.maxMarks ?? questionRows.reduce((sum, q) => sum + q.maxMarks, 0);
    const percentageScore = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
    const passingPercentage = metaAssignment.passingPercentage ?? 0;
    const passed = percentageScore >= passingPercentage;

    await db
        .update(attempts)
        .set({
            answers: body.answers,
            marks,
            percentageScore: String(percentageScore.toFixed(2)),
            status: passed ? "Completed" : "Failed",
            completedAt: new Date(),
        })
        .where(eq(attempts.id, attempt.id));

    const [updated] = await db
        .update(assignments)
        .set({ status: passed ? "Completed" : "Failed", updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id))
        .returning();

    // Re-fetch with meta for the flat response.
    const [fullRow] = await db
        .select({ assignment: assignments, metaAssignment: metaAssignments })
        .from(assignments)
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .where(eq(assignments.id, assignment_id))
        .limit(1);

    return c.json(mapAssignment({ ...fullRow!.assignment, metaAssignment: fullRow!.metaAssignment }), 200);
};

assignmentAPI.safeOpenapi(submitAssignmentSpec, submitAssignmentHandler);

// # Reassign Assignment

const reassignAssignmentHandler: SafeRouteHandler<typeof reassignAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [original] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!original) return c.json({ message: "Assignment not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), original.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    if (original.status !== "Failed") {
        return c.json({ message: "Assignment must be in Failed status to be reassigned" }, 422);
    }

    await db
        .insert(assignments)
        .values({
            metaAssignmentId: original.metaAssignmentId,
            traineeId: original.traineeId,
            processId: original.processId,
            reassignedIndex: original.reassignedIndex + 1,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        });

    return c.body(null, 201);
};

assignmentAPI.safeOpenapi(reassignAssignmentSpec, reassignAssignmentHandler);

// # Assign Trainees

const assignTraineesHandler: SafeRouteHandler<typeof assignTraineesSpec> = async c => {
    const body = c.req.valid("json");

    const [meta] = await db
        .select()
        .from(metaAssignments)
        .where(eq(metaAssignments.taskId, body.metaAssignmentId))
        .limit(1);
    if (!meta) return c.json({ message: "Content/Task not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), meta.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const existingUsers = await db.select({ id: users.id }).from(users).where(inArray(users.id, body.traineeIds));
    if (existingUsers.length !== body.traineeIds.length) {
        return c.json({ message: "One or more trainees not found" }, 404);
    }

    // Verify each trainee is in the process.
    const userProcRows = await db
        .select({ userId: userProcesses.userId })
        .from(userProcesses)
        .where(and(eq(userProcesses.processId, meta.processId), inArray(userProcesses.userId, body.traineeIds)));
    const enrolledSet = new Set(userProcRows.map(r => r.userId));
    for (const traineeId of body.traineeIds) {
        if (!enrolledSet.has(traineeId)) {
            return c.json({ message: `Trainee ${traineeId} is not enrolled in this process` }, 404);
        }
    }

    await db
        .insert(assignments)
        .values(
            body.traineeIds.map(traineeId => ({
                metaAssignmentId: meta.id,
                traineeId,
                processId: meta.processId,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        );

    return c.body(null, 201);
};

assignmentAPI.safeOpenapi(assignTraineesSpec, assignTraineesHandler);
