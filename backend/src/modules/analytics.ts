import type { analyzedAttemptSchema } from "@lms/shared/spec/analytics.spec";
import {
    getBatchAttemptsSpec,
    getBatchBottlenecksSpec,
    getBatchSummarySpec,
    getTraineeAttemptsTimelineSpec,
    getTraineeOverviewSpec,
} from "@lms/shared/spec/analytics.spec";
import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { tags } from "../db/schema/content_questions.ts";
import { questionTags, taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import {
    assignments,
    attempts,
    courseEnrollments,
    courseItems,
    courses,
    metaAssignments,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { batches } from "../db/schema/users_processes.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

export const analyticsAPI = new SafeOpenAPIHono();

function differenceInDays(dateLeft: Date, dateRight: Date): number {
    return Math.round((dateLeft.getTime() - dateRight.getTime()) / (1000 * 60 * 60 * 24));
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

async function getTaskTags(taskId: string): Promise<string[]> {
    const rows = await db
        .select({ name: tags.name })
        .from(taskQuestions)
        .innerJoin(questionTags, eq(taskQuestions.questionId, questionTags.questionId))
        .innerJoin(tags, eq(questionTags.tagId, tags.id))
        .where(eq(taskQuestions.taskId, taskId));
    return [...new Set(rows.map(r => r.name))];
}

async function getBatch(batchId: string) {
    const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
    return batch ?? null;
}

async function getBatchTraineeIds(batchId: string): Promise<string[]> {
    const rows = await db
        .select({ userId: userProcesses.userId })
        .from(userProcesses)
        .where(
            and(
                eq(userProcesses.batchId, batchId),
                eq(userProcesses.role, "Trainee"),
                eq(userProcesses.isBlocked, false),
            ),
        );
    return rows.map(r => r.userId);
}

async function verifyTraineeInBatch(batchId: string, traineeId: string): Promise<boolean> {
    const [row] = await db
        .select({ userId: userProcesses.userId })
        .from(userProcesses)
        .where(
            and(
                eq(userProcesses.batchId, batchId),
                eq(userProcesses.userId, traineeId),
                eq(userProcesses.role, "Trainee"),
                eq(userProcesses.isBlocked, false),
            ),
        )
        .limit(1);
    return !!row;
}

// # Batch Summary

const getBatchSummaryHandler: SafeRouteHandler<typeof getBatchSummarySpec> = async c => {
    const { batch_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) {
        return c.json(
            { overallProgress: { onTrack: 0, behind: 0, ahead: 0 }, activeTrainees: 0, contentEngagement: 0 },
            200,
        );
    }

    const [assignmentRows, attemptRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), inArray(assignments.traineeId, traineeIds))),
        db
            .select()
            .from(attempts)
            .where(and(eq(attempts.type, "Assignment"), inArray(attempts.assignmentId, []))),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), inArray(courseEnrollments.traineeId, traineeIds))),
    ]);

    // Fetch assignment→metaAssignment mapping for due_date/type/title
    const metaIds = assignmentRows.map(a => a.metaAssignmentId);
    const metaRows = metaIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, metaIds))
        : [];
    const metaMap = new Map(metaRows.map(m => [m.id, m]));

    // Fetch attempts for these assignments
    const assignmentIds = assignmentRows.map(a => a.id);
    const assignmentAttemptRows = assignmentIds.length
        ? await db
              .select()
              .from(attempts)
              .where(and(eq(attempts.type, "Assignment"), inArray(attempts.assignmentId, assignmentIds)))
        : [];

    // assignmentId → latest completion date / interaction date from attempts
    const completionDateMap = new Map<string, Date>();
    const lastAttemptDateMap = new Map<string, Date>();
    for (const a of assignmentAttemptRows) {
        if (a.assignmentId && a.completedAt) {
            const existing = completionDateMap.get(a.assignmentId);
            if (!existing || a.completedAt > existing) completionDateMap.set(a.assignmentId, a.completedAt);
        }
        if (a.assignmentId) {
            const existingDate = lastAttemptDateMap.get(a.assignmentId);
            if (!existingDate || a.createdAt > existingDate) lastAttemptDateMap.set(a.assignmentId, a.createdAt);
        }
    }

    let onTrack = 0,
        behind = 0,
        ahead = 0;
    const activeAssignees = new Set<string>();
    let countTotalContent = 0,
        countCompletedContent = 0;
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const now = new Date();

    for (const assignment of assignmentRows) {
        const meta = metaMap.get(assignment.metaAssignmentId);
        if (assignment.status === "Completed") {
            const completedAt = completionDateMap.get(assignment.id);
            if (completedAt && meta) {
                const daysEarly = differenceInDays(meta.dueDate, completedAt);
                if (daysEarly >= 3) ahead++;
                else onTrack++;
            } else {
                onTrack++;
            }
        } else if (meta && now > meta.dueDate) {
            behind++;
        }

        const lastInteractedDate = lastAttemptDateMap.get(assignment.id) ?? assignment.updatedAt;
        if (lastInteractedDate >= sevenDaysAgo) activeAssignees.add(assignment.traineeId);

        if (meta?.type === "Content") {
            countTotalContent++;
            if (assignment.status === "Completed") countCompletedContent++;
        }
    }

    const enrollmentIds = enrollmentRows.map(e => e.id);
    const courseAttemptRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(attempts)
                  .where(and(eq(attempts.type, "CourseItem"), inArray(attempts.enrollmentId, enrollmentIds)))
            : [];

    // Fetch item→metaAssignment mapping for type
    const courseItemIds = courseAttemptRows.map(a => a.itemId).filter(Boolean) as string[];
    const itemRows = courseItemIds.length
        ? await db.select().from(courseItems).where(inArray(courseItems.id, courseItemIds))
        : [];
    const itemMetaIds = itemRows.map(i => i.metaAssignmentId);
    const itemMetaRows = itemMetaIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, itemMetaIds))
        : [];
    const itemMetaMap = new Map(itemMetaRows.map(m => [m.id, m]));
    const itemMap = new Map(itemRows.map(i => [i.id, i]));

    for (const enrollment of enrollmentRows) {
        const traineeId = enrollment.traineeId;

        if (enrollment.status === "Completed") onTrack++;
        else if (enrollment.status === "Failed" || enrollment.status === "Archived") behind++;

        if (enrollment.updatedAt >= sevenDaysAgo) activeAssignees.add(traineeId);

        for (const attempt of courseAttemptRows.filter(a => a.enrollmentId === enrollment.id)) {
            const item = attempt.itemId ? itemMap.get(attempt.itemId) : null;
            const meta = item ? itemMetaMap.get(item.metaAssignmentId) : null;
            if (meta?.type === "Content") {
                countTotalContent++;
                if (attempt.status === "Completed") countCompletedContent++;
            }
        }
    }

    return c.json(
        {
            overallProgress: { onTrack, behind, ahead },
            activeTrainees: activeAssignees.size,
            contentEngagement: round((countCompletedContent / countTotalContent) * 100, 1) || 0,
        },
        200,
    );
};

analyticsAPI.safeOpenapi(getBatchSummarySpec, getBatchSummaryHandler);

// # Batch Bottlenecks

const getBatchBottlenecksHandler: SafeRouteHandler<typeof getBatchBottlenecksSpec> = async c => {
    const { batch_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) return c.json([], 200);

    const [assignmentRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), inArray(assignments.traineeId, traineeIds))),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), inArray(courseEnrollments.traineeId, traineeIds))),
    ]);

    // Fetch meta for all assignments
    const metaIds = assignmentRows.map(a => a.metaAssignmentId);
    const metaRows = metaIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, metaIds))
        : [];
    const metaMap = new Map(metaRows.map(m => [m.id, m]));

    // Fetch attempts for these assignments
    const assignmentIds = assignmentRows.map(a => a.id);
    const assignmentAttemptRows = assignmentIds.length
        ? await db
              .select()
              .from(attempts)
              .where(and(eq(attempts.type, "Assignment"), inArray(attempts.assignmentId, assignmentIds)))
        : [];

    // assignmentId → attempts
    const attemptsByAssignment = new Map<string, typeof assignmentAttemptRows>();
    for (const a of assignmentAttemptRows) {
        if (!a.assignmentId) continue;
        const arr = attemptsByAssignment.get(a.assignmentId) ?? [];
        arr.push(a);
        attemptsByAssignment.set(a.assignmentId, arr);
    }

    const groups: Record<
        string,
        {
            timeSum: number;
            timeCount: number;
            scoreSum: number;
            scoreCount: number;
            failureCount: number;
            totalCount: number;
        }
    > = {};

    for (const assignment of assignmentRows) {
        const meta = metaMap.get(assignment.metaAssignmentId);
        const name = meta?.title || "Unknown";
        if (!groups[name]) {
            groups[name] = { timeSum: 0, timeCount: 0, scoreSum: 0, scoreCount: 0, failureCount: 0, totalCount: 0 };
        }
        const g = groups[name];
        g.totalCount++;

        const attempts = attemptsByAssignment.get(assignment.id) ?? [];
        const latestAttempt = attempts.reduce(
            (max, a) => (a.attemptNumber > (max?.attemptNumber ?? 0) ? a : max),
            attempts[0],
        );

        if (latestAttempt?.completedAt) {
            const daysTaken = differenceInDays(latestAttempt.completedAt, assignment.createdAt);
            g.timeSum += daysTaken;
            g.timeCount++;
        }

        if (meta?.type === "Task" && latestAttempt?.marks != null) {
            g.scoreSum += latestAttempt.marks;
            g.scoreCount++;
        }

        if ((latestAttempt?.attemptNumber ?? 0) > 1 || latestAttempt?.status === "Failed") {
            g.failureCount++;
        }
    }

    // Course enrollment items
    const enrollmentIds = enrollmentRows.map(e => e.id);
    const courseAttemptRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(attempts)
                  .where(and(eq(attempts.type, "CourseItem"), inArray(attempts.enrollmentId, enrollmentIds)))
            : [];

    const courseIds = enrollmentRows.map(e => e.courseId);
    const courseRows =
        courseIds.length > 0 ? await db.select().from(courses).where(inArray(courses.id, courseIds)) : [];
    const courseTitleMap = new Map(courseRows.map(c => [c.id, c.title]));

    // Fetch item→meta mapping
    const courseItemIds = courseAttemptRows.map(a => a.itemId).filter(Boolean) as string[];
    const itemRows = courseItemIds.length
        ? await db.select().from(courseItems).where(inArray(courseItems.id, courseItemIds))
        : [];
    const itemMetaIds = itemRows.map(i => i.metaAssignmentId);
    const itemMetaRows = itemMetaIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, itemMetaIds))
        : [];
    const itemMetaMap = new Map(itemMetaRows.map(m => [m.id, m]));
    const itemMap = new Map(itemRows.map(i => [i.id, i]));

    for (const enrollment of enrollmentRows) {
        const courseTitle = courseTitleMap.get(enrollment.courseId) ?? "Unknown Course";
        for (const attempt of courseAttemptRows.filter(a => a.enrollmentId === enrollment.id)) {
            const item = attempt.itemId ? itemMap.get(attempt.itemId) : null;
            const meta = item ? itemMetaMap.get(item.metaAssignmentId) : null;
            const itemName = `${courseTitle} - Item`;
            if (!groups[itemName]) {
                groups[itemName] = {
                    timeSum: 0,
                    timeCount: 0,
                    scoreSum: 0,
                    scoreCount: 0,
                    failureCount: 0,
                    totalCount: 0,
                };
            }
            const g = groups[itemName];
            g.totalCount++;

            if (attempt.status === "Completed" || attempt.status === "Failed") {
                const daysTaken = differenceInDays(enrollment.updatedAt, enrollment.createdAt);
                g.timeSum += daysTaken;
                g.timeCount++;
            }

            if (meta?.type === "Task" && attempt.marks != null) {
                g.scoreSum += attempt.marks;
                g.scoreCount++;
            }

            if ((attempt.attemptNumber ?? 0) > 1 || attempt.status === "Failed") {
                g.failureCount++;
            }
        }
    }

    const result = Object.entries(groups).map(([name, g]) => ({
        name,
        avgTime: round(g.timeSum / g.timeCount, 1) || 0,
        avgScore: round(g.scoreSum / g.scoreCount, 2) || 0,
        failureRate: round((g.failureCount / g.totalCount) * 100, 1) || 0,
    }));

    return c.json(result, 200);
};

analyticsAPI.safeOpenapi(getBatchBottlenecksSpec, getBatchBottlenecksHandler);

// # Batch Attempts

const getBatchAttemptsHandler: SafeRouteHandler<typeof getBatchAttemptsSpec> = async c => {
    const { batch_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) return c.json({ attempts: [], tasks: [], total: 0 }, 200);

    // Assignment quiz attempts: attempts → assignments → metaAssignments → tasks
    const assignmentAttemptRows = await db
        .select({ attempt: attempts, assignment: assignments, metaAssignment: metaAssignments, task: tasks })
        .from(attempts)
        .innerJoin(assignments, eq(attempts.assignmentId, assignments.id))
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .leftJoin(tasks, eq(metaAssignments.taskId, tasks.id))
        .where(
            and(
                eq(attempts.type, "Assignment"),
                eq(assignments.processId, processId),
                inArray(assignments.traineeId, traineeIds),
                eq(metaAssignments.type, "Task"),
            ),
        );

    // Course item quiz attempts: attempts → courseEnrollments → courseItems → metaAssignments → tasks
    const courseAttemptRows = await db
        .select({
            attempt: attempts,
            enrollment: courseEnrollments,
            course: courses,
            item: courseItems,
            metaAssignment: metaAssignments,
            task: tasks,
        })
        .from(attempts)
        .innerJoin(courseEnrollments, eq(attempts.enrollmentId, courseEnrollments.id))
        .innerJoin(courseItems, eq(attempts.itemId, courseItems.id))
        .innerJoin(metaAssignments, eq(courseItems.metaAssignmentId, metaAssignments.id))
        .leftJoin(courses, eq(courseEnrollments.courseId, courses.id))
        .leftJoin(tasks, eq(metaAssignments.taskId, tasks.id))
        .where(
            and(
                eq(attempts.type, "CourseItem"),
                eq(courseEnrollments.processId, processId),
                inArray(courseEnrollments.traineeId, traineeIds),
                eq(metaAssignments.type, "Task"),
            ),
        );

    // Batch-fetch tags for all unique tasks
    const allTaskIds = new Set<string>();
    for (const row of assignmentAttemptRows) if (row.task) allTaskIds.add(row.task.id);
    for (const row of courseAttemptRows) if (row.task) allTaskIds.add(row.task.id);
    const taskTagsMap = new Map<string, string[]>();
    for (const taskId of allTaskIds) {
        taskTagsMap.set(taskId, await getTaskTags(taskId));
    }

    const attemptList: z.infer<typeof analyzedAttemptSchema>[] = [];
    const taskScores: Record<string, { title: string; scores: number[] }> = {};

    for (const { attempt, assignment, metaAssignment, task } of assignmentAttemptRows) {
        if (!task) continue;

        attemptList.push({
            id: attempt.id,
            type: "Assignment",
            attemptNumber: attempt.attemptNumber,
            status: attempt.status,
            completedAt: attempt.completedAt?.toISOString() ?? null,
            marks: attempt.marks!,
            percentageScore: attempt.percentageScore ? Number(attempt.percentageScore) : null,
            createdAt: attempt.createdAt.toISOString(),
            updatedAt: attempt.updatedAt.toISOString(),
            taskId: task.id,
            title: metaAssignment.title || task.title || "Unknown",
            sourceTitle: metaAssignment.title || "Unknown",
            isPractice: metaAssignment.isPractice ?? undefined,
            tags: taskTagsMap.get(task.id) ?? [],
            passingPercentage: task.passingPercentage ?? undefined,
            maxMarks: task.maxMarks ?? undefined,
            traineeId: assignment.traineeId,
        });

        if (metaAssignment.isPractice !== true) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            if (attempt.marks != null) taskScores[task.id].scores.push(attempt.marks);
        }
    }

    for (const { attempt, enrollment, course, metaAssignment, task } of courseAttemptRows) {
        if (!task) continue;

        attemptList.push({
            id: attempt.id,
            type: "CourseItem",
            attemptNumber: attempt.attemptNumber,
            status: attempt.status,
            completedAt: attempt.completedAt?.toISOString() ?? null,
            marks: attempt.marks!,
            percentageScore: attempt.percentageScore ? Number(attempt.percentageScore) : null,
            createdAt: attempt.createdAt.toISOString(),
            updatedAt: attempt.updatedAt.toISOString(),
            taskId: task.id,
            title: task.title,
            sourceTitle: course?.title ?? "Unknown",
            isPractice: metaAssignment.isPractice ?? undefined,
            tags: taskTagsMap.get(task.id) ?? [],
            passingPercentage: task.passingPercentage ?? undefined,
            maxMarks: task.maxMarks ?? undefined,
            traineeId: enrollment.traineeId,
        });

        if (metaAssignment.isPractice !== true && attempt.marks != null) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(attempt.marks);
        }
    }

    const tasksAggregate = Object.entries(taskScores).map(([id, data]) => ({
        id,
        title: data.title,
        avgScore: round(data.scores.reduce((a, b) => a + b, 0) / data.scores.length, 2),
    }));

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const total = attemptList.length;
    const paginatedAttempts = attemptList.slice(offset, offset + limit);

    return c.json({ attempts: paginatedAttempts, tasks: tasksAggregate, total }, 200);
};

analyticsAPI.safeOpenapi(getBatchAttemptsSpec, getBatchAttemptsHandler);

// # Trainee Overview

const getTraineeOverviewHandler: SafeRouteHandler<typeof getTraineeOverviewSpec> = async c => {
    const { batch_id, trainee_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch or trainee not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const enrolled = await verifyTraineeInBatch(batch_id, trainee_id);
    if (!enrolled) return c.json({ message: "Batch or trainee not found" }, 404);

    const processId = batch.processId;

    const [assignmentRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), eq(assignments.traineeId, trainee_id))),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), eq(courseEnrollments.traineeId, trainee_id))),
    ]);

    // Fetch meta for due date checks
    const metaIds = assignmentRows.map(a => a.metaAssignmentId);
    const metaRows = metaIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, metaIds))
        : [];
    const metaMap = new Map(metaRows.map(m => [m.id, m]));

    const enrollmentIds = enrollmentRows.map(e => e.id);
    const courseAttemptRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(attempts)
                  .where(and(eq(attempts.type, "CourseItem"), inArray(attempts.enrollmentId, enrollmentIds)))
            : [];

    const assignmentTotal = assignmentRows.length;
    const assignmentCompleted = assignmentRows.filter(a => a.status === "Completed").length;

    let courseItemTotal = 0;
    let courseItemCompleted = 0;
    for (const attempt of courseAttemptRows) {
        courseItemTotal++;
        if (attempt.status === "Completed") courseItemCompleted++;
    }

    const total = assignmentTotal + courseItemTotal;
    const completed = assignmentCompleted + courseItemCompleted;
    const completionPercentage = total > 0 ? round((completed / total) * 100, 1) : 0;

    const now = new Date();
    const assignmentBehind = assignmentRows.some(a => {
        if (a.status === "Completed") return false;
        const meta = metaMap.get(a.metaAssignmentId);
        return meta ? now > meta.dueDate : false;
    });
    const courseBehind = enrollmentRows.some(enrollment => {
        if (enrollment.status === "Completed") return false;
        return courseAttemptRows.filter(a => a.enrollmentId === enrollment.id).some(a => a.status === "Failed");
    });

    return c.json({ completionPercentage, status: assignmentBehind || courseBehind ? "Behind" : "On Track" }, 200);
};

analyticsAPI.safeOpenapi(getTraineeOverviewSpec, getTraineeOverviewHandler);

// # Trainee Attempts Timeline

const getTraineeAttemptsTimelineHandler: SafeRouteHandler<typeof getTraineeAttemptsTimelineSpec> = async c => {
    const { batch_id, trainee_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch or trainee not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const enrolled = await verifyTraineeInBatch(batch_id, trainee_id);
    if (!enrolled) return c.json({ message: "Batch or trainee not found" }, 404);

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);

    // Assignment quiz attempts (batch-wide, for per-task averages)
    const assignmentAttemptRows = await db
        .select({ attempt: attempts, assignment: assignments, metaAssignment: metaAssignments, task: tasks })
        .from(attempts)
        .innerJoin(assignments, eq(attempts.assignmentId, assignments.id))
        .innerJoin(metaAssignments, eq(assignments.metaAssignmentId, metaAssignments.id))
        .leftJoin(tasks, eq(metaAssignments.taskId, tasks.id))
        .where(
            and(
                eq(attempts.type, "Assignment"),
                eq(assignments.processId, processId),
                inArray(assignments.traineeId, traineeIds),
                eq(metaAssignments.type, "Task"),
            ),
        );

    // Course item quiz attempts (batch-wide)
    const courseAttemptRows = await db
        .select({
            attempt: attempts,
            enrollment: courseEnrollments,
            course: courses,
            item: courseItems,
            metaAssignment: metaAssignments,
            task: tasks,
        })
        .from(attempts)
        .innerJoin(courseEnrollments, eq(attempts.enrollmentId, courseEnrollments.id))
        .innerJoin(courseItems, eq(attempts.itemId, courseItems.id))
        .innerJoin(metaAssignments, eq(courseItems.metaAssignmentId, metaAssignments.id))
        .leftJoin(courses, eq(courseEnrollments.courseId, courses.id))
        .leftJoin(tasks, eq(metaAssignments.taskId, tasks.id))
        .where(
            and(
                eq(attempts.type, "CourseItem"),
                eq(courseEnrollments.processId, processId),
                inArray(courseEnrollments.traineeId, traineeIds),
                eq(metaAssignments.type, "Task"),
            ),
        );

    // Batch-fetch tags for all unique tasks
    const allTaskIds = new Set<string>();
    for (const row of assignmentAttemptRows) if (row.task) allTaskIds.add(row.task.id);
    for (const row of courseAttemptRows) if (row.task) allTaskIds.add(row.task.id);
    const taskTagsMap = new Map<string, string[]>();
    for (const taskId of allTaskIds) {
        taskTagsMap.set(taskId, await getTaskTags(taskId));
    }

    const attemptList: z.infer<typeof analyzedAttemptSchema>[] = [];
    const taskScores: Record<string, { title: string; scores: number[] }> = {};

    for (const { attempt, assignment, metaAssignment, task } of assignmentAttemptRows) {
        if (!task) continue;

        attemptList.push({
            id: attempt.id,
            type: "Assignment",
            attemptNumber: attempt.attemptNumber,
            status: attempt.status,
            completedAt: attempt.completedAt?.toISOString() ?? null,
            marks: attempt.marks!,
            percentageScore: attempt.percentageScore ? Number(attempt.percentageScore) : null,
            createdAt: attempt.createdAt.toISOString(),
            updatedAt: attempt.updatedAt.toISOString(),
            taskId: task.id,
            title: metaAssignment.title || task.title || "Unknown",
            sourceTitle: metaAssignment.title || "Unknown",
            isPractice: metaAssignment.isPractice ?? undefined,
            tags: taskTagsMap.get(task.id) ?? [],
            passingPercentage: task.passingPercentage ?? undefined,
            maxMarks: task.maxMarks ?? undefined,
            traineeId: assignment.traineeId,
        });

        if (metaAssignment.isPractice !== true) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            if (attempt.marks != null) taskScores[task.id].scores.push(attempt.marks);
        }
    }

    for (const { attempt, enrollment, course, metaAssignment, task } of courseAttemptRows) {
        if (!task) continue;

        attemptList.push({
            id: attempt.id,
            type: "CourseItem",
            attemptNumber: attempt.attemptNumber,
            status: attempt.status,
            completedAt: attempt.completedAt?.toISOString() ?? null,
            marks: attempt.marks!,
            percentageScore: attempt.percentageScore ? Number(attempt.percentageScore) : null,
            createdAt: attempt.createdAt.toISOString(),
            updatedAt: attempt.updatedAt.toISOString(),
            taskId: task.id,
            title: task.title,
            sourceTitle: course?.title ?? "Unknown",
            isPractice: metaAssignment.isPractice ?? undefined,
            tags: taskTagsMap.get(task.id) ?? [],
            passingPercentage: task.passingPercentage ?? undefined,
            maxMarks: task.maxMarks ?? undefined,
            traineeId: enrollment.traineeId,
        });

        if (metaAssignment.isPractice !== true && attempt.marks != null) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(attempt.marks);
        }
    }

    const tasksAggregate = Object.entries(taskScores).map(([id, data]) => ({
        id,
        title: data.title,
        avgScore: round(data.scores.reduce((a, b) => a + b, 0) / data.scores.length, 2),
    }));

    const traineeAttempts = attemptList.filter(a => a.traineeId === trainee_id);

    return c.json({ attempts: traineeAttempts, tasks: tasksAggregate, total: traineeAttempts.length }, 200);
};

analyticsAPI.safeOpenapi(getTraineeAttemptsTimelineSpec, getTraineeAttemptsTimelineHandler);
