import type { AttemptInfoSchema, QuizQuestionSchema } from "@lms/shared/spec/quiz.spec";
import {
    getAttemptInfoSpec,
    getLatestAttemptSpec,
    getQuizQuestionsSpec,
    syncAttemptSpec,
} from "@lms/shared/spec/quiz.spec";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions } from "../db/schema/jointables.ts";
import {
    assignments,
    attempts,
    courseEnrollments,
    courseItems,
    metaAssignments,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

export const quizAPI = new SafeOpenAPIHono();

// # Helpers

async function getTaskQuestionIds(taskId: string): Promise<string[]> {
    const pool = await db
        .select({ questionId: taskQuestions.questionId })
        .from(taskQuestions)
        .where(eq(taskQuestions.taskId, taskId))
        .orderBy(taskQuestions.sortOrder);
    return pool.map(r => r.questionId);
}

function mapQuizQuestion(
    question: typeof questions.$inferSelect,
    options: (typeof questionOptions.$inferSelect)[],
    includeIsCorrect: boolean,
): z.infer<typeof QuizQuestionSchema> {
    return {
        id: question.id,
        text: question.text,
        type: question.type,
        allowMultiple: question.allowMultiple,
        maxMarks: question.maxMarks,
        difficulty: question.difficulty,
        options: options.map(o => ({
            id: o.id,
            text: o.text,
            sortOrder: o.sortOrder,
            ...(includeIsCorrect ? { isCorrect: o.isCorrect } : {}),
        })),
    };
}

async function fetchQuestions(
    questionIds: string[],
    includeIsCorrect: boolean,
): Promise<z.infer<typeof QuizQuestionSchema>[]> {
    if (questionIds.length === 0) return [];
    const questionRows = await db.select().from(questions).where(inArray(questions.id, questionIds));
    const questionMap = new Map(questionRows.map(q => [q.id, q]));
    const optionRows = await db
        .select()
        .from(questionOptions)
        .where(inArray(questionOptions.questionId, questionIds))
        .orderBy(questionOptions.sortOrder);
    const optionsByQuestion = new Map<string, (typeof questionOptions.$inferSelect)[]>();
    for (const opt of optionRows) {
        const list = optionsByQuestion.get(opt.questionId) ?? [];
        list.push(opt);
        optionsByQuestion.set(opt.questionId, list);
    }
    return questionIds
        .map(id => {
            const q = questionMap.get(id);
            if (!q) return null;
            return mapQuizQuestion(q, optionsByQuestion.get(id) ?? [], includeIsCorrect);
        })
        .filter((q): q is z.infer<typeof QuizQuestionSchema> => q !== null);
}

function mapAttemptInfo(row: typeof attempts.$inferSelect): z.infer<typeof AttemptInfoSchema> {
    const base = {
        id: row.id,
        type: row.type,
        attemptNumber: row.attemptNumber,
        status: row.status,
        assignmentId: row.assignmentId,
        enrollmentId: row.enrollmentId,
        itemId: row.itemId,
        completedAt: row.completedAt ? row.completedAt.toISOString() : undefined,
        marks: row.marks,
        percentageScore: row.percentageScore ? Number(row.percentageScore) : undefined,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        answers: (row.answers as z.infer<typeof AttemptInfoSchema>["answers"]) ?? null,
    };
    return base as z.infer<typeof AttemptInfoSchema>;
}

// Verify the caller owns the attempt. Takes the already-fetched attempt row — no refetch.
// Also verifies that the attempt's parent links back to the expected meta_assignment_id.
async function verifyOwnership(
    attempt: typeof attempts.$inferSelect,
    userId: string,
    metaAssignmentId: string,
): Promise<boolean> {
    if (attempt.type === "Assignment" && attempt.assignmentId) {
        const [row] = await db
            .select({ traineeId: assignments.traineeId, metaAssignmentId: assignments.metaAssignmentId })
            .from(assignments)
            .where(eq(assignments.id, attempt.assignmentId))
            .limit(1);
        return row?.traineeId === userId && row?.metaAssignmentId === metaAssignmentId;
    }

    if (attempt.type === "CourseItem" && attempt.enrollmentId && attempt.itemId) {
        const [row] = await db
            .select({ traineeId: courseEnrollments.traineeId, metaAssignmentId: courseItems.metaAssignmentId })
            .from(courseEnrollments)
            .innerJoin(courseItems, eq(courseItems.id, attempt.itemId))
            .where(eq(courseEnrollments.id, attempt.enrollmentId))
            .limit(1);
        return row?.traineeId === userId && row?.metaAssignmentId === metaAssignmentId;
    }

    return false;
}

// Fetch meta_assignment + task in one join.
async function getMetaAssignmentWithTask(metaAssignmentId: string) {
    const [row] = await db
        .select({ metaAssignment: metaAssignments, task: tasks })
        .from(metaAssignments)
        .leftJoin(tasks, eq(metaAssignments.taskId, tasks.id))
        .where(eq(metaAssignments.id, metaAssignmentId))
        .limit(1);
    return row ?? null;
}

// # Get Quiz Questions

const getQuizQuestionsHandler: SafeRouteHandler<typeof getQuizQuestionsSpec> = async c => {
    const { meta_assignment_id } = c.req.valid("param");
    const { attempt_id } = c.req.valid("query");
    const userId = c.get("userId");

    const metaRow = await getMetaAssignmentWithTask(meta_assignment_id);
    if (!metaRow) return c.json({ message: "Meta-assignment not found" }, 404);
    const { metaAssignment, task } = metaRow;
    if (!task) return c.json({ message: "Not a quiz task" }, 422);

    // Manager preview: no attempt_id — return the full pool with isCorrect.
    if (!attempt_id) {
        if (!(await isTrainerOrAdmin(userId, metaAssignment.processId))) {
            return c.json({ message: "Not authorized to preview this quiz" }, 403);
        }
        const questionIds = await getTaskQuestionIds(task.id);
        const result = await fetchQuestions(questionIds, true);
        return c.json(result, 200);
    }

    // Trainee: fetch the attempt and verify ownership.
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attempt_id)).limit(1);
    if (!attempt) return c.json({ message: "Attempt not found" }, 404);

    if (!(await verifyOwnership(attempt, userId, meta_assignment_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    let questionIds: string[];
    if (task.type === "Randomized Quiz" && attempt.randQuestions?.length) {
        questionIds = attempt.randQuestions;
    } else {
        questionIds = await getTaskQuestionIds(task.id);
    }

    const includeIsCorrect = metaAssignment.isPractice ?? false;
    const result = await fetchQuestions(questionIds, includeIsCorrect);
    return c.json(result, 200);
};

quizAPI.safeOpenapi(getQuizQuestionsSpec, getQuizQuestionsHandler);

// # Get Latest Attempt

const getLatestAttemptHandler: SafeRouteHandler<typeof getLatestAttemptSpec> = async c => {
    const { type, quiz_id } = c.req.valid("param");
    const userId = c.get("userId");

    if (type === "Assignment") {
        const [assignment] = await db.select().from(assignments).where(eq(assignments.id, quiz_id)).limit(1);
        if (!assignment) return c.json({ message: "Assignment not found" }, 404);
        if (assignment.traineeId !== userId) return c.json({ message: "Not authorized" }, 403);

        const [latest] = await db
            .select()
            .from(attempts)
            .where(eq(attempts.assignmentId, quiz_id))
            .orderBy(desc(attempts.attemptNumber))
            .limit(1);
        if (!latest) return c.json({ message: "No attempt found" }, 404);
        return c.json(mapAttemptInfo(latest), 200);
    }

    // type === "CourseItem": quiz_id is a course_item_id.
    const [latest] = await db
        .select()
        .from(attempts)
        .innerJoin(courseEnrollments, eq(attempts.enrollmentId, courseEnrollments.id))
        .where(and(eq(attempts.itemId, quiz_id), eq(courseEnrollments.traineeId, userId)))
        .orderBy(desc(attempts.attemptNumber))
        .limit(1);
    if (!latest) return c.json({ message: "No attempt found" }, 404);
    return c.json(mapAttemptInfo(latest.attempts), 200);
};

quizAPI.safeOpenapi(getLatestAttemptSpec, getLatestAttemptHandler);

// # Get Attempt Info

const getAttemptInfoHandler: SafeRouteHandler<typeof getAttemptInfoSpec> = async c => {
    const { attempt_id } = c.req.valid("param");
    const userId = c.get("userId");

    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attempt_id)).limit(1);
    if (!attempt) return c.json({ message: "Attempt not found" }, 404);

    // For ownership, we need the meta_assignment_id from the attempt's parent.
    // Fetch it in one query based on attempt type.
    let metaAssignmentId: string | null = null;
    if (attempt.type === "Assignment" && attempt.assignmentId) {
        const [row] = await db
            .select({ metaAssignmentId: assignments.metaAssignmentId, traineeId: assignments.traineeId })
            .from(assignments)
            .where(eq(assignments.id, attempt.assignmentId))
            .limit(1);
        if (row?.traineeId !== userId) return c.json({ message: "Not authorized" }, 403);
        metaAssignmentId = row.metaAssignmentId;
    } else if (attempt.type === "CourseItem" && attempt.enrollmentId && attempt.itemId) {
        const [row] = await db
            .select({ traineeId: courseEnrollments.traineeId, metaAssignmentId: courseItems.metaAssignmentId })
            .from(courseEnrollments)
            .innerJoin(courseItems, eq(courseItems.id, attempt.itemId))
            .where(eq(courseEnrollments.id, attempt.enrollmentId))
            .limit(1);
        if (row?.traineeId !== userId) return c.json({ message: "Not authorized" }, 403);
        metaAssignmentId = row.metaAssignmentId;
    }

    if (!metaAssignmentId) return c.json({ message: "Not authorized" }, 403);

    return c.json(mapAttemptInfo(attempt), 200);
};

quizAPI.safeOpenapi(getAttemptInfoSpec, getAttemptInfoHandler);

// # Sync Attempt (save draft)

const syncAttemptHandler: SafeRouteHandler<typeof syncAttemptSpec> = async c => {
    const { attempt_id } = c.req.valid("param");
    const body = c.req.valid("json");
    const userId = c.get("userId");

    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attempt_id)).limit(1);
    if (!attempt) return c.json({ message: "Attempt not found" }, 404);

    // Ownership check: fetch parent's traineeId in one query.
    let authorized = false;
    if (attempt.type === "Assignment" && attempt.assignmentId) {
        const [row] = await db
            .select({ traineeId: assignments.traineeId })
            .from(assignments)
            .where(eq(assignments.id, attempt.assignmentId))
            .limit(1);
        authorized = row?.traineeId === userId;
    } else if (attempt.type === "CourseItem" && attempt.enrollmentId) {
        const [row] = await db
            .select({ traineeId: courseEnrollments.traineeId })
            .from(courseEnrollments)
            .where(eq(courseEnrollments.id, attempt.enrollmentId))
            .limit(1);
        authorized = row?.traineeId === userId;
    }

    if (!authorized) return c.json({ message: "Not authorized" }, 403);

    if (attempt.status !== "In Progress") {
        return c.json({ message: "Sync is only allowed while the attempt is in progress" }, 422);
    }

    await db.update(attempts).set({ answers: body.answers }).where(eq(attempts.id, attempt_id));
    return c.body(null, 204);
};

quizAPI.safeOpenapi(syncAttemptSpec, syncAttemptHandler);
