import {
    getBatchAttemptsSpec,
    getBatchBottlenecksSpec,
    getBatchSummarySpec,
    getTraineeAttemptsTimelineSpec,
    getTraineeOverviewSpec,
} from "@lms/shared/spec/analytics.spec";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db/client.ts";
import { tags } from "../db/schema/content_questions.ts";
import { questionTags, taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import {
    assignmentResponses,
    assignments,
    courseEnrollments,
    courseItems,
    courses,
    enrollmentItemProgress,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { batches } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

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

// Verify the batch exists, return the batch row (which carries process_id). Returns null if not found.
async function getBatch(batchId: string) {
    const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
    return batch ?? null;
}

// Resolve the set of trainee user IDs enrolled in a batch.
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

// Verify the trainee exists and is enrolled in the batch.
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

// ── Batch Summary ───────────────────────────────────────

const getBatchSummaryHandler: SafeRouteHandler<typeof getBatchSummarySpec> = async c => {
    const { batch_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) {
        return c.json(
            { overallProgress: { onTrack: 0, behind: 0, ahead: 0 }, activeTrainees: 0, contentEngagement: 0 },
            200,
        );
    }

    const [assignmentRows, responseRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), inArray(assignments.assigneeId, traineeIds))),
        db
            .select()
            .from(assignmentResponses)
            .where(
                and(eq(assignmentResponses.processId, processId), inArray(assignmentResponses.traineeId, traineeIds)),
            ),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), inArray(courseEnrollments.traineeId, traineeIds))),
    ]);

    // assignmentId → latest completion date / interaction date from responses
    const completionDateMap = new Map<string, Date>();
    const lastResponseDateMap = new Map<string, Date>();
    for (const r of responseRows) {
        if (r.completionDate) {
            const existing = completionDateMap.get(r.assignmentId);
            if (!existing || r.completionDate > existing) completionDateMap.set(r.assignmentId, r.completionDate);
        }
        const existingDate = lastResponseDateMap.get(r.assignmentId);
        if (!existingDate || r.createdAt > existingDate) lastResponseDateMap.set(r.assignmentId, r.createdAt);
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
        if (assignment.status === "Completed") {
            const completedAt = completionDateMap.get(assignment.id);
            if (completedAt) {
                const daysEarly = differenceInDays(assignment.dueDate, completedAt);
                if (daysEarly >= 3) ahead++;
                else onTrack++;
            } else {
                onTrack++;
            }
        } else if (now > assignment.dueDate) {
            behind++;
        }

        const lastInteractedDate = lastResponseDateMap.get(assignment.id) ?? assignment.updatedAt;
        if (lastInteractedDate >= sevenDaysAgo) activeAssignees.add(assignment.assigneeId);

        if (assignment.type === "Content") {
            countTotalContent++;
            if (assignment.status === "Completed") countCompletedContent++;
        }
    }

    const enrollmentIds = enrollmentRows.map(e => e.id);
    const itemProgressRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(enrollmentItemProgress)
                  .where(inArray(enrollmentItemProgress.enrollmentId, enrollmentIds))
            : [];

    for (const enrollment of enrollmentRows) {
        const traineeId = enrollment.traineeId;

        if (enrollment.status === "Completed") onTrack++;
        else if (enrollment.status === "Failed" || enrollment.status === "Archived") behind++;

        if (enrollment.updatedAt >= sevenDaysAgo) activeAssignees.add(traineeId);

        for (const item of itemProgressRows.filter(i => i.enrollmentId === enrollment.id)) {
            if (item.type === "Content") {
                countTotalContent++;
                if (item.status === "Completed") countCompletedContent++;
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

// ── Batch Bottlenecks ──────────────────────────────────

const getBatchBottlenecksHandler: SafeRouteHandler<typeof getBatchBottlenecksSpec> = async c => {
    const { batch_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) return c.json([], 200);

    const [assignmentRows, responseRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), inArray(assignments.assigneeId, traineeIds))),
        db
            .select()
            .from(assignmentResponses)
            .where(
                and(eq(assignmentResponses.processId, processId), inArray(assignmentResponses.traineeId, traineeIds)),
            ),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), inArray(courseEnrollments.traineeId, traineeIds))),
    ]);

    // assignmentId → latest response (by attempt number)
    const latestResponseMap = new Map<string, (typeof assignmentResponses.$inferSelect)[]>();
    for (const r of responseRows) {
        const arr = latestResponseMap.get(r.assignmentId) ?? [];
        arr.push(r);
        latestResponseMap.set(r.assignmentId, arr);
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
        const name = assignment.title || "Unknown";
        if (!groups[name]) {
            groups[name] = { timeSum: 0, timeCount: 0, scoreSum: 0, scoreCount: 0, failureCount: 0, totalCount: 0 };
        }
        const g = groups[name];
        g.totalCount++;

        const responses = latestResponseMap.get(assignment.id) ?? [];
        const latestResponse = responses.reduce((max, r) => (r.attempt > (max?.attempt ?? 0) ? r : max), responses[0]);

        if (latestResponse?.completionDate) {
            const daysTaken = differenceInDays(latestResponse.completionDate, assignment.createdAt);
            g.timeSum += daysTaken;
            g.timeCount++;
        }

        if (assignment.type === "Task" && latestResponse?.marks != null) {
            g.scoreSum += latestResponse.marks;
            g.scoreCount++;
        }

        if ((latestResponse?.attempt ?? 0) > 1 || latestResponse?.passed === false) {
            g.failureCount++;
        }
    }

    // Course enrollment items
    const enrollmentIds = enrollmentRows.map(e => e.id);
    const itemProgressRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(enrollmentItemProgress)
                  .where(inArray(enrollmentItemProgress.enrollmentId, enrollmentIds))
            : [];

    const courseIds = enrollmentRows.map(e => e.courseId);
    const courseRows =
        courseIds.length > 0 ? await db.select().from(courses).where(inArray(courses.id, courseIds)) : [];
    const courseTitleMap = new Map(courseRows.map(c => [c.id, c.title]));

    for (const enrollment of enrollmentRows) {
        const courseTitle = courseTitleMap.get(enrollment.courseId) ?? "Unknown Course";
        for (const item of itemProgressRows.filter(i => i.enrollmentId === enrollment.id)) {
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

            // No item-level completion date; use enrollment updatedAt as proxy
            if (item.status === "Completed" || item.status === "Failed") {
                const daysTaken = differenceInDays(enrollment.updatedAt, enrollment.createdAt);
                g.timeSum += daysTaken;
                g.timeCount++;
            }

            if (item.type === "Task" && item.marks != null) {
                g.scoreSum += item.marks;
                g.scoreCount++;
            }

            if ((item.attempt ?? 0) > 1 || item.status === "Failed") {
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

// ── Batch Attempts ─────────────────────────────────────

const getBatchAttemptsHandler: SafeRouteHandler<typeof getBatchAttemptsSpec> = async c => {
    const { batch_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch not found" }, 404);

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);
    if (traineeIds.length === 0) return c.json({ attempts: [], tasks: [], total: 0 }, 200);

    // Assignment quiz attempts
    const assignmentAttemptRows = await db
        .select({ response: assignmentResponses, assignment: assignments, task: tasks })
        .from(assignmentResponses)
        .innerJoin(assignments, eq(assignmentResponses.assignmentId, assignments.id))
        .leftJoin(tasks, eq(assignments.taskId, tasks.id))
        .where(
            and(
                eq(assignmentResponses.processId, processId),
                inArray(assignmentResponses.traineeId, traineeIds),
                eq(assignments.type, "Task"),
            ),
        );

    // Course item quiz attempts
    const courseAttemptRows = await db
        .select({
            progress: enrollmentItemProgress,
            enrollment: courseEnrollments,
            course: courses,
            item: courseItems,
            task: tasks,
        })
        .from(enrollmentItemProgress)
        .innerJoin(courseEnrollments, eq(enrollmentItemProgress.enrollmentId, courseEnrollments.id))
        .innerJoin(courseItems, eq(enrollmentItemProgress.itemId, courseItems.id))
        .leftJoin(courses, eq(courseEnrollments.courseId, courses.id))
        .leftJoin(tasks, eq(courseItems.taskId, tasks.id))
        .where(
            and(
                eq(courseEnrollments.processId, processId),
                inArray(courseEnrollments.traineeId, traineeIds),
                eq(enrollmentItemProgress.type, "Task"),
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

    const attempts = [];
    const taskScores: Record<string, { title: string; scores: number[] }> = {};

    for (const { response, assignment, task } of assignmentAttemptRows) {
        if (!task) continue;

        attempts.push({
            assignmentId: response.assignmentId,
            taskId: task.id,
            title: assignment.title || task.title || "Unknown",
            isPractice: assignment.isPractice ?? undefined,
            partOf: "Assignment",
            tags: taskTagsMap.get(task.id) ?? [],
            score: response.marks,
            maxMarks: task.maxMarks ?? undefined,
            passingPercentage: task.passingPercentage ?? undefined,
            attempt: response.attempt,
            lastAttemptDate: response.createdAt.toISOString(),
            traineeId: response.traineeId,
        });

        // Only Test-mode attempts contribute to avgScore
        if (assignment.isPractice !== true) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(response.marks);
        }
    }

    for (const { progress, enrollment, course, item, task } of courseAttemptRows) {
        if (!task) continue;
        if ((progress.attempt ?? 0) === 0) continue;

        attempts.push({
            taskId: task.id,
            title: task.title,
            isPractice: item.isPractice ?? undefined,
            partOf: `Course ${course?.title ?? "Unknown"}`,
            tags: taskTagsMap.get(task.id) ?? [],
            score: progress.marks ?? 0,
            maxMarks: task.maxMarks ?? undefined,
            passingPercentage: task.passingPercentage ?? undefined,
            attempt: progress.attempt,
            lastAttemptDate: progress.createdAt.toISOString(),
            traineeId: enrollment.traineeId,
        });

        if (item.isPractice !== true && progress.marks != null) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(progress.marks);
        }
    }

    const tasksAggregate = Object.entries(taskScores).map(([id, data]) => ({
        id,
        title: data.title,
        avgScore: round(data.scores.reduce((a, b) => a + b, 0) / data.scores.length, 2),
    }));

    // Paginate attempts (tasks is returned in full)
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const total = attempts.length;
    const paginatedAttempts = attempts.slice(offset, offset + limit);

    return c.json({ attempts: paginatedAttempts, tasks: tasksAggregate, total }, 200);
};

analyticsAPI.safeOpenapi(getBatchAttemptsSpec, getBatchAttemptsHandler);

// ── Trainee Overview ───────────────────────────────────

const getTraineeOverviewHandler: SafeRouteHandler<typeof getTraineeOverviewSpec> = async c => {
    const { batch_id, trainee_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch or trainee not found" }, 404);

    const enrolled = await verifyTraineeInBatch(batch_id, trainee_id);
    if (!enrolled) return c.json({ message: "Batch or trainee not found" }, 404);

    const processId = batch.processId;

    const [assignmentRows, enrollmentRows] = await Promise.all([
        db
            .select()
            .from(assignments)
            .where(and(eq(assignments.processId, processId), eq(assignments.assigneeId, trainee_id))),
        db
            .select()
            .from(courseEnrollments)
            .where(and(eq(courseEnrollments.processId, processId), eq(courseEnrollments.traineeId, trainee_id))),
    ]);

    const enrollmentIds = enrollmentRows.map(e => e.id);
    const itemProgressRows =
        enrollmentIds.length > 0
            ? await db
                  .select()
                  .from(enrollmentItemProgress)
                  .where(inArray(enrollmentItemProgress.enrollmentId, enrollmentIds))
            : [];

    const assignmentTotal = assignmentRows.length;
    const assignmentCompleted = assignmentRows.filter(a => a.status === "Completed").length;

    let courseItemTotal = 0;
    let courseItemCompleted = 0;
    for (const item of itemProgressRows) {
        courseItemTotal++;
        if (item.status === "Completed") courseItemCompleted++;
    }

    const total = assignmentTotal + courseItemTotal;
    const completed = assignmentCompleted + courseItemCompleted;
    const completionPercentage = total > 0 ? round((completed / total) * 100, 1) : 0;

    const now = new Date();
    const assignmentBehind = assignmentRows.some(a => a.status !== "Completed" && now > a.dueDate);
    const courseBehind = enrollmentRows.some(enrollment => {
        if (enrollment.status === "Completed") return false;
        return itemProgressRows.filter(i => i.enrollmentId === enrollment.id).some(i => i.status === "Failed");
    });

    return c.json({ completionPercentage, status: assignmentBehind || courseBehind ? "Behind" : "On Track" }, 200);
};

analyticsAPI.safeOpenapi(getTraineeOverviewSpec, getTraineeOverviewHandler);

// ── Trainee Attempts Timeline ──────────────────────────

const getTraineeAttemptsTimelineHandler: SafeRouteHandler<typeof getTraineeAttemptsTimelineSpec> = async c => {
    const { batch_id, trainee_id } = c.req.valid("param");

    const batch = await getBatch(batch_id);
    if (!batch) return c.json({ message: "Batch or trainee not found" }, 404);

    const enrolled = await verifyTraineeInBatch(batch_id, trainee_id);
    if (!enrolled) return c.json({ message: "Batch or trainee not found" }, 404);

    const processId = batch.processId;
    const traineeIds = await getBatchTraineeIds(batch_id);

    // Assignment quiz attempts (batch-wide, for per-task averages)
    const assignmentAttemptRows = await db
        .select({ response: assignmentResponses, assignment: assignments, task: tasks })
        .from(assignmentResponses)
        .innerJoin(assignments, eq(assignmentResponses.assignmentId, assignments.id))
        .leftJoin(tasks, eq(assignments.taskId, tasks.id))
        .where(
            and(
                eq(assignmentResponses.processId, processId),
                inArray(assignmentResponses.traineeId, traineeIds),
                eq(assignments.type, "Task"),
            ),
        );

    // Course item quiz attempts (batch-wide)
    const courseAttemptRows = await db
        .select({
            progress: enrollmentItemProgress,
            enrollment: courseEnrollments,
            course: courses,
            item: courseItems,
            task: tasks,
        })
        .from(enrollmentItemProgress)
        .innerJoin(courseEnrollments, eq(enrollmentItemProgress.enrollmentId, courseEnrollments.id))
        .innerJoin(courseItems, eq(enrollmentItemProgress.itemId, courseItems.id))
        .leftJoin(courses, eq(courseEnrollments.courseId, courses.id))
        .leftJoin(tasks, eq(courseItems.taskId, tasks.id))
        .where(
            and(
                eq(courseEnrollments.processId, processId),
                inArray(courseEnrollments.traineeId, traineeIds),
                eq(enrollmentItemProgress.type, "Task"),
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

    const attempts = [];
    const taskScores: Record<string, { title: string; scores: number[] }> = {};

    for (const { response, assignment, task } of assignmentAttemptRows) {
        if (!task) continue;

        attempts.push({
            assignmentId: response.assignmentId,
            taskId: task.id,
            title: assignment.title || task.title || "Unknown",
            isPractice: assignment.isPractice ?? undefined,
            partOf: "Assignment",
            tags: taskTagsMap.get(task.id) ?? [],
            score: response.marks,
            maxMarks: task.maxMarks ?? undefined,
            passingPercentage: task.passingPercentage ?? undefined,
            attempt: response.attempt,
            lastAttemptDate: response.createdAt.toISOString(),
            traineeId: response.traineeId,
        });

        if (assignment.isPractice !== true) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(response.marks);
        }
    }

    for (const { progress, enrollment, course, item, task } of courseAttemptRows) {
        if (!task) continue;
        if ((progress.attempt ?? 0) === 0) continue;

        attempts.push({
            taskId: task.id,
            title: task.title,
            isPractice: item.isPractice ?? undefined,
            partOf: `Course ${course?.title ?? "Unknown"}`,
            tags: taskTagsMap.get(task.id) ?? [],
            score: progress.marks ?? 0,
            maxMarks: task.maxMarks ?? undefined,
            passingPercentage: task.passingPercentage ?? undefined,
            attempt: progress.attempt,
            lastAttemptDate: progress.createdAt.toISOString(),
            traineeId: enrollment.traineeId,
        });

        if (item.isPractice !== true && progress.marks != null) {
            if (!taskScores[task.id]) taskScores[task.id] = { title: task.title, scores: [] };
            taskScores[task.id].scores.push(progress.marks);
        }
    }

    const tasksAggregate = Object.entries(taskScores).map(([id, data]) => ({
        id,
        title: data.title,
        avgScore: round(data.scores.reduce((a, b) => a + b, 0) / data.scores.length, 2),
    }));

    // Filter attempts to just this trainee
    const traineeAttempts = attempts.filter(a => a.traineeId === trainee_id);

    return c.json({ attempts: traineeAttempts, tasks: tasksAggregate, total: traineeAttempts.length }, 200);
};

analyticsAPI.safeOpenapi(getTraineeAttemptsTimelineSpec, getTraineeAttemptsTimelineHandler);
