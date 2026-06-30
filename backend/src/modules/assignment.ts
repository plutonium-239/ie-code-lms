import {
    assignTraineesSpec,
    createAssignmentSpec,
    getAssignmentByIdSpec,
    getAssignmentsByProcessSpec,
    getAssignmentsByUserSpec,
    submitAssignmentSpec,
    updateAssignmentSpec,
} from "@lms/shared/spec/assignment.spec";
import { and, eq, ilike, inArray, sql } from "drizzle-orm";

import { db } from "../db/client.ts";
import { contents, questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import { assignmentResponses, assignments, tasks } from "../db/schema/tasks_assignments_courses.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

export const assignmentAPI = new SafeOpenAPIHono();

// ── Helpers ─────────────────────────────────────────────

function mapAssignment(row: typeof assignments.$inferSelect) {
    return {
        id: row.id,
        processId: row.processId,
        type: row.type,
        taskId: row.taskId ?? undefined,
        contentId: row.contentId ?? undefined,
        assigneeId: row.assigneeId,
        title: row.title ?? undefined,
        status: row.status,
        maxAttempts: row.maxAttempts ?? undefined,
        passingPercentage: row.passingPercentage ?? undefined,
        dueDate: row.dueDate,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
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
                dueDate: body.dueDate,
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

// ── Update Assignment (start/complete) ──────────────────

const updateAssignmentHandler: SafeRouteHandler<typeof updateAssignmentSpec> = async c => {
    const { assignment_id } = c.req.valid("param");
    const { action } = c.req.valid("json");

    const [existing] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!existing) return c.json({ message: "Assignment not found" }, 404);

    const newStatus = action === "start" ? "In Progress" : "Completed";

    const [updated] = await db
        .update(assignments)
        .set({ status: newStatus, updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id))
        .returning();

    return c.json(mapAssignment(updated), 200);
};

assignmentAPI.safeOpenapi(updateAssignmentSpec, updateAssignmentHandler);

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
    if (!task || task.type !== "Quiz") {
        return c.json({ message: "Task must be a quiz type" }, 422);
    }

    const taskQuestionRows = await db
        .select({ questionId: taskQuestions.questionId, sortOrder: taskQuestions.sortOrder })
        .from(taskQuestions)
        .where(eq(taskQuestions.taskId, task.id))
        .orderBy(taskQuestions.sortOrder);

    const questionIds = taskQuestionRows.map(r => r.questionId);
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
    for (let i = 0; i < taskQuestionRows.length; i++) {
        const tq = taskQuestionRows[i];
        const answer = body.answers[i];
        if (!answer || answer.questionId !== tq.questionId) {
            return c.json({ message: `Answer at index ${i} does not match question ${tq.questionId}` }, 422);
        }

        const question = questionMap.get(tq.questionId);
        if (!question) continue;

        const options = optionsByQuestion.get(tq.questionId) ?? [];
        const selectedIds = new Set(answer.selectedOptionIds);

        const correctIds = new Set(options.filter(o => o.isCorrect).map(o => o.id));
        if (selectedIds.size === correctIds.size && [...selectedIds].every(id => correctIds.has(id))) {
            if (question.maxMarks) marks += question.maxMarks;
        }
    }

    const maxMarks = task.maxMarks ?? 0;
    const percentageScore = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
    const passingPercentage = assignment.passingPercentage ?? task.passingPercentage ?? 0;
    const passed = percentageScore >= passingPercentage;

    const [maxAttemptRow] = await db
        .select({ maxAttempt: sql<number>`max(${assignmentResponses.attempt})` })
        .from(assignmentResponses)
        .where(eq(assignmentResponses.assignmentId, assignment_id));
    const nextAttempt = (maxAttemptRow?.maxAttempt ?? 0) + 1;

    await db
        .insert(assignmentResponses)
        .values({
            assignmentId: assignment_id,
            traineeId: assignment.assigneeId,
            processId: assignment.processId,
            attempt: nextAttempt,
            response: body.answers,
            marks,
            percentageScore: String(percentageScore.toFixed(2)),
            passed,
            completed: true,
            completionDate: new Date().toISOString(),
        });

    const [updated] = await db
        .update(assignments)
        .set({ status: "Completed", updatedBy: c.get("userId") })
        .where(eq(assignments.id, assignment_id))
        .returning();

    return c.json(mapAssignment(updated), 200);
};

assignmentAPI.safeOpenapi(submitAssignmentSpec, submitAssignmentHandler);

// ── Assign Trainees ─────────────────────────────────────

const assignTraineesHandler: SafeRouteHandler<typeof assignTraineesSpec> = async c => {
    const { assignment_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [original] = await db.select().from(assignments).where(eq(assignments.id, assignment_id)).limit(1);
    if (!original) return c.json({ message: "Assignment not found" }, 404);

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

    await db
        .insert(assignments)
        .values(
            body.traineeIds.map(traineeId => ({
                assigneeId: traineeId,
                processId: original.processId,
                type: original.type,
                taskId: original.taskId,
                contentId: original.contentId,
                title: original.title,
                maxAttempts: original.maxAttempts,
                passingPercentage: original.passingPercentage,
                dueDate: original.dueDate,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        );

    return c.body(null, 201);
};

assignmentAPI.safeOpenapi(assignTraineesSpec, assignTraineesHandler);
