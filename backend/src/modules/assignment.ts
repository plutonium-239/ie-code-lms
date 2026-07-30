import {
    AssignmentSchema,
    assignTraineesSpec,
    createAssignmentSpec,
    getAssignmentByIdSpec,
    getAssignmentsByProcessSpec,
    getAssignmentsByUserSpec,
    reassignAssignmentSpec,
    startAssignmentSpec,
    submitAssignmentSpec,
} from "@lms/shared/spec/assignment.spec";
import { and, eq, ilike, inArray, max } from "drizzle-orm";
import { z } from "zod";

import { db } from "../db/client.ts";
import { contents, questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import { assignmentResponses, assignments, tasks } from "../db/schema/tasks_assignments_courses.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

export const assignmentAPI = new SafeOpenAPIHono();

// ── Helpers ─────────────────────────────────────────────

function mapAssignment(assignment: typeof assignments.$inferSelect): z.infer<typeof AssignmentSchema> {
    return {
        ...assignment,

        taskId: assignment.taskId ?? undefined,
        contentId: assignment.contentId ?? undefined,
        title: assignment.title ?? undefined,
        maxAttempts: assignment.maxAttempts ?? undefined,
        passingPercentage: assignment.passingPercentage ?? undefined,

        dueDate: assignment.dueDate.toISOString(),
        createdAt: assignment.createdAt.toISOString(),
        updatedAt: assignment.updatedAt.toISOString(),
    };
}

// ── Create Assignment ───────────────────────────────────

const createAssignmentHandler: SafeRouteHandler<typeof createAssignmentSpec> = async c => {
    const body = c.req.valid("json");

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const assigneeRows = await db.select({ id: users.id }).from(users).where(inArray(users.id, body.assigneeIds));
    if (assigneeRows.length !== body.assigneeIds.length) {
        return c.json({ message: "One or more assignees not found" }, 404);
    }

    if (body.type === "Content" && body.contentId) {
        const [content] = await db
            .select({ id: contents.id })
            .from(contents)
            .where(and(eq(contents.id, body.contentId), eq(contents.processId, body.processId)))
            .limit(1);
        if (!content) return c.json({ message: "Content not found in this process" }, 404);
    } else if (body.type === "Task" && body.taskId) {
        const [task] = await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(eq(tasks.id, body.taskId), eq(tasks.processId, body.processId)))
            .limit(1);
        if (!task) return c.json({ message: "Task not found in this process" }, 404);
    }

    const rows = await db
        .insert(assignments)
        .values(
            body.assigneeIds.map(assigneeId => ({
                assigneeId,
                processId: body.processId,
                type: body.type,
                taskId: body.taskId ?? null,
                contentId: body.contentId ?? null,
                title: body.title ?? null,
                maxAttempts: body.maxAttempts,
                passingPercentage: body.passingPercentage,
                isPractice: body.type === "Task" ? (body.isPractice ?? false) : null,
                dueDate: new Date(body.dueDate),
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        )
        .returning();

    return c.json(rows.map(mapAssignment), 201);
};

assignmentAPI.safeOpenapi(createAssignmentSpec, createAssignmentHandler);

// ── Get Assignments By User ─────────────────────────────

const getAssignmentsByUserHandler: SafeRouteHandler<typeof getAssignmentsByUserSpec> = async c => {
    const { process_id, user_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "User or process not found" }, 404);

    const [user] = await db.select().from(users).where(eq(users.id, user_id)).limit(1);
    if (!user) return c.json({ message: "User or process not found" }, 404);

    const conditions = and(
        eq(assignments.processId, process_id),
        eq(assignments.assigneeId, user_id),
        query.status ? eq(assignments.status, query.status) : undefined,
        query.query ? ilike(assignments.title, `%${query.query}%`) : undefined,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const result = await db.select().from(assignments).where(conditions).limit(limit).offset(offset);
    return c.json(result.map(mapAssignment), 200);
};

assignmentAPI.safeOpenapi(getAssignmentsByUserSpec, getAssignmentsByUserHandler);

// ── Get Assignments By Process ──────────────────────────

const getAssignmentsByProcessHandler: SafeRouteHandler<typeof getAssignmentsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const result = await db.select().from(assignments).where(eq(assignments.processId, process_id));
    return c.json(result.map(mapAssignment), 200);
};

assignmentAPI.safeOpenapi(getAssignmentsByProcessSpec, getAssignmentsByProcessHandler);

// ── Get Assignment By ID ────────────────────────────────

const getAssignmentByIdHandler: SafeRouteHandler<typeof getAssignmentByIdSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [assignment] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!assignment) return c.json({ message: "Assignment not found" }, 404);

    return c.json(mapAssignment(assignment), 200);
};

assignmentAPI.safeOpenapi(getAssignmentByIdSpec, getAssignmentByIdHandler);

// ── Start Assignment ────────────────────────────────────

const startAssignmentHandler: SafeRouteHandler<typeof startAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [existing] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!existing) return c.json({ message: "Assignment not found" }, 404);

    if (existing.status === "In Progress") {
        return c.json({ message: "Assignment is already in progress" }, 422);
    }

    const [maxAttemptRow] = await db
        .select({ maxAttempt: max(assignmentResponses.attempt) })
        .from(assignmentResponses)
        .where(eq(assignmentResponses.assignmentId, assignment_id));
    const nextAttempt = (maxAttemptRow?.maxAttempt ?? 0) + 1;

    let randQuestions: string[] | undefined;

    if (existing.taskId) {
        const [task] = await db.select().from(tasks).where(eq(tasks.id, existing.taskId)).limit(1);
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

            randQuestions = [
                ...pick("Beginner", task.numEasy ?? 0),
                ...pick("Intermediate", task.numMedium ?? 0),
                ...pick("Advanced", task.numHard ?? 0),
            ];
        }
    }

    await db
        .insert(assignmentResponses)
        .values({
            assignmentId: assignment_id,
            traineeId: existing.assigneeId,
            processId: existing.processId,
            attempt: nextAttempt,
            seen: true,
            completed: false,
            marks: 0,
            passed: false,
            ...(randQuestions ? { randQuestions } : {}),
        });

    const [updated] = await db
        .update(assignments)
        .set({ status: "In Progress", updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id))
        .returning();

    return c.json(mapAssignment(updated), 200);
};

assignmentAPI.safeOpenapi(startAssignmentSpec, startAssignmentHandler);

// ── Submit Assignment ───────────────────────────────────

const submitAssignmentHandler: SafeRouteHandler<typeof submitAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [assignment] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!assignment) return c.json({ message: "Assignment not found" }, 404);

    if (assignment.type !== "Task" || !assignment.taskId) {
        return c.json({ message: "Only task assignments can be submitted" }, 422);
    }
    if (assignment.status !== "In Progress") {
        return c.json({ message: "Assignment must be in progress to submit" }, 422);
    }

    const [task] = await db.select().from(tasks).where(eq(tasks.id, assignment.taskId)).limit(1);
    if (!task || (task.type !== "Quiz" && task.type !== "Randomized Quiz")) {
        return c.json({ message: "Task must be a quiz type" }, 422);
    }

    const [response] = await db
        .select()
        .from(assignmentResponses)
        .where(and(eq(assignmentResponses.assignmentId, assignment_id), eq(assignmentResponses.completed, false)))
        .limit(1);

    if (!response) {
        return c.json({ message: "No active attempt found. Call /start first." }, 422);
    }

    let questionIds: string[];
    if (response.randQuestions && response.randQuestions.length > 0) {
        questionIds = response.randQuestions;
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
            if (question.maxMarks) marks += question.maxMarks;
        }
    }

    const maxMarks = task.maxMarks ?? questionRows.reduce((sum, q) => sum + (q.maxMarks ?? 0), 0);
    const percentageScore = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
    const passingPercentage = assignment.passingPercentage ?? task.passingPercentage ?? 0;
    const passed = percentageScore >= passingPercentage;

    await db
        .update(assignmentResponses)
        .set({
            response: body.answers,
            marks,
            percentageScore: String(percentageScore.toFixed(2)),
            passed,
            completed: true,
            completionDate: new Date(),
        })
        .where(eq(assignmentResponses.id, response.id));

    const [updated] = await db
        .update(assignments)
        .set({ status: passed ? "Completed" : "Failed", updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id))
        .returning();

    return c.json(mapAssignment(updated), 200);
};

assignmentAPI.safeOpenapi(submitAssignmentSpec, submitAssignmentHandler);

// ── Reassign Assignment ────────────────────────────────

const reassignAssignmentHandler: SafeRouteHandler<typeof reassignAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");

    const [original] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!original) return c.json({ message: "Assignment not found" }, 404);

    if (original.type !== "Task" || !original.taskId) {
        return c.json({ message: "Only task assignments can be reassigned" }, 422);
    }
    if (original.status !== "Failed") {
        return c.json({ message: "Assignment must be in Failed status to be reassigned" }, 422);
    }

    await db
        .insert(assignments)
        .values({
            assigneeId: original.assigneeId,
            processId: original.processId,
            type: original.type,
            taskId: original.taskId,
            contentId: original.contentId,
            title: original.title,
            maxAttempts: original.maxAttempts,
            passingPercentage: original.passingPercentage,
            isPractice: original.isPractice,
            dueDate: original.dueDate,
            reassignedIndex: original.reassignedIndex + 1,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        });

    return c.body(null, 201);
};

assignmentAPI.safeOpenapi(reassignAssignmentSpec, reassignAssignmentHandler);

// ── Assign Trainees ─────────────────────────────────────

const assignTraineesHandler: SafeRouteHandler<typeof assignTraineesSpec> = async c => {
    const body = c.req.valid("json");

    // Find a representative assignment by the referring task or content id
    const refCondition = body.taskId
        ? eq(assignments.taskId, body.taskId)
        : body.contentId
          ? eq(assignments.contentId, body.contentId)
          : undefined;
    if (!refCondition) return c.json({ message: "Content/Task not found" }, 404);

    const [original] = await db.select().from(assignments).where(refCondition).limit(1);
    if (!original) return c.json({ message: "Content/Task not found" }, 404);

    // Verify each trainee exists and is enrolled in the process
    const enrolledRows = await db
        .select({ userId: userProcesses.userId })
        .from(userProcesses)
        .where(and(eq(userProcesses.processId, original.processId), inArray(userProcesses.userId, body.traineeIds)));
    const enrolledIds = new Set(enrolledRows.map(r => r.userId));
    for (const tid of body.traineeIds) {
        if (!enrolledIds.has(tid)) {
            return c.json({ message: `Trainee ${tid} is not enrolled in this process` }, 404);
        }
    }

    // Exclude trainees already assigned to this content/task
    const existingRows = await db
        .select({ assigneeId: assignments.assigneeId })
        .from(assignments)
        .where(and(refCondition, inArray(assignments.assigneeId, body.traineeIds)));
    const alreadyAssigned = new Set(existingRows.map(r => r.assigneeId));
    const newTraineeIds = body.traineeIds.filter(tid => !alreadyAssigned.has(tid));

    if (newTraineeIds.length === 0) {
        return c.body(null, 201);
    }

    await db
        .insert(assignments)
        .values(
            newTraineeIds.map(traineeId => ({
                assigneeId: traineeId,
                processId: original.processId,
                type: original.type,
                taskId: original.taskId,
                contentId: original.contentId,
                title: original.title,
                maxAttempts: original.maxAttempts,
                passingPercentage: original.passingPercentage,
                isPractice: original.isPractice,
                dueDate: original.dueDate,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        );

    return c.body(null, 201);
};

assignmentAPI.safeOpenapi(assignTraineesSpec, assignTraineesHandler);
