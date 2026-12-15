import type { CourseSchema, EnrollmentSchema } from "@lms/shared/spec/course.spec";
import {
    assignCourseSpec,
    checkCourseTitleSpec,
    createCourseSpec,
    getAllCoursesSpec,
    getAssigneeListSpec,
    getCourseByIdSpec,
    getEnrollmentByIdSpec,
    getEnrollmentProgressSpec,
    getEnrollmentsByProcessSpec,
    getMyEnrollmentsSpec,
    reassignEnrollmentSpec,
    startCourseItemSpec,
    submitCourseItemSpec,
    updateCourseSpec,
} from "@lms/shared/spec/course.spec";
import { and, desc, eq, inArray, max, sum } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { contents, questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import {
    attempts,
    courseEnrollments,
    courseItems,
    courseModules,
    courses,
    metaAssignments,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { processes } from "../db/schema/users_processes.ts";
import { isSuperAdmin, isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { buildMetaInsert, mapAttempt, mapMetaAssignment } from "./assignment.ts";

export const courseAPI = new SafeOpenAPIHono();

// # Helpers

async function getCourseStructure(courseId: string) {
    const modules = await db
        .select()
        .from(courseModules)
        .where(eq(courseModules.courseId, courseId))
        .orderBy(courseModules.sortOrder);

    if (modules.length === 0) return { modules: [], estimatedDuration: undefined };

    const moduleIds = modules.map(m => m.id);
    const items = await db
        .select()
        .from(courseItems)
        .where(inArray(courseItems.moduleId, moduleIds))
        .orderBy(courseItems.sortOrder);

    const itemsByModule = new Map<string, typeof items>();
    for (const item of items) {
        const list = itemsByModule.get(item.moduleId) ?? [];
        list.push(item);
        itemsByModule.set(item.moduleId, list);
    }

    // Fetch meta_assignments for all items to get content/task refs + durations.
    const metaAssignmentIds = items.map(i => i.metaAssignmentId);
    const metaRows = metaAssignmentIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, metaAssignmentIds))
        : [];
    const metaMap = new Map(metaRows.map(m => [m.id, m]));

    const contentIds = metaRows.filter(m => m.contentId).map(m => m.contentId!);
    const taskIds = metaRows.filter(m => m.taskId).map(m => m.taskId!);

    let estimatedDuration = 0;
    if (contentIds.length > 0) {
        const [row] = await db
            .select({ total: sum(contents.duration) })
            .from(contents)
            .where(inArray(contents.id, contentIds));
        estimatedDuration += Number(row.total) || 0;
    }
    if (taskIds.length > 0) {
        const [row] = await db
            .select({ total: sum(tasks.duration) })
            .from(tasks)
            .where(inArray(tasks.id, taskIds));
        estimatedDuration += Number(row.total) || 0;
    }

    const mappedModules = modules.map(m => ({
        id: m.id,
        courseId: m.courseId,
        sortOrder: m.sortOrder,
        title: m.title,
        description: m.description ?? undefined,
        items: (itemsByModule.get(m.id) ?? []).map(item => ({
            id: item.id,
            moduleId: item.moduleId,
            sortOrder: item.sortOrder,
            metaAssignment: mapMetaAssignment(metaMap.get(item.metaAssignmentId)!),
        })),
    }));

    return { modules: mappedModules, estimatedDuration };
}

function mapCourse(
    course: typeof courses.$inferSelect,
    structure: Awaited<ReturnType<typeof getCourseStructure>>,
): z.infer<typeof CourseSchema> {
    return {
        id: course.id,
        title: course.title,
        description: course.description ?? undefined,
        processId: course.processId,
        thumbnail: course.thumbnail ?? undefined,
        estimatedDuration: structure.estimatedDuration || undefined,
        status: course.status,
        createdAt: course.createdAt.toISOString(),
        updatedAt: course.updatedAt.toISOString(),
        modules: structure.modules,
    };
}

// Computed course-level due date: the latest item due date across a course's items.
// Batched — resolves due dates for multiple enrollments in one pass per distinct course.
async function computeEnrollmentDueDates(
    enrollmentRows: (typeof courseEnrollments.$inferSelect)[],
): Promise<Map<string, Date>> {
    if (enrollmentRows.length === 0) return new Map();
    const courseIds = [...new Set(enrollmentRows.map(e => e.courseId))];
    const result = new Map<string, Date>();
    for (const courseId of courseIds) {
        const moduleIds = (
            await db.select({ id: courseModules.id }).from(courseModules).where(eq(courseModules.courseId, courseId))
        ).map(m => m.id);
        if (moduleIds.length === 0) continue;
        const items = await db
            .select({ metaAssignmentId: courseItems.metaAssignmentId })
            .from(courseItems)
            .where(inArray(courseItems.moduleId, moduleIds));
        if (items.length === 0) continue;
        const metaRows = await db
            .select({ dueDate: metaAssignments.dueDate })
            .from(metaAssignments)
            .where(
                inArray(
                    metaAssignments.id,
                    items.map(i => i.metaAssignmentId),
                ),
            );
        if (metaRows.length === 0) continue;
        const maxDue = metaRows.reduce((max, r) => (r.dueDate > max ? r.dueDate : max), metaRows[0].dueDate);
        for (const e of enrollmentRows.filter(en => en.courseId === courseId)) {
            result.set(e.id, maxDue);
        }
    }
    return result;
}

function mapEnrollment(
    enrollment: typeof courseEnrollments.$inferSelect,
    dueDate: Date,
): z.infer<typeof EnrollmentSchema> {
    return {
        id: enrollment.id,
        courseId: enrollment.courseId,
        traineeId: enrollment.traineeId,
        processId: enrollment.processId,
        createdBy: enrollment.createdBy,
        status: enrollment.status,
        reassignedIndex: enrollment.reassignedIndex,
        dueDate: dueDate.toISOString(),
        createdAt: enrollment.createdAt.toISOString(),
        updatedAt: enrollment.updatedAt.toISOString(),
    };
}

async function canReadCourse(userId: string, courseId: string, processId: string): Promise<boolean> {
    if (await isTrainerOrAdmin(userId, processId)) return true;
    const enrollments = await db
        .select({ id: courseEnrollments.id })
        .from(courseEnrollments)
        .where(and(eq(courseEnrollments.courseId, courseId), eq(courseEnrollments.traineeId, userId)))
        .limit(1);
    return enrollments.length > 0;
}

// # Create Course

const createCourseHandler: SafeRouteHandler<typeof createCourseSpec> = async c => {
    const body = c.req.valid("json");
    const callerId = c.get("userId");

    if (!(await isTrainerOrAdmin(callerId, body.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [course] = await db
        .insert(courses)
        .values({
            title: body.title,
            description: body.description,
            processId: body.processId,
            thumbnail: body.thumbnail,
            createdBy: callerId,
            updatedBy: callerId,
        })
        .returning();

    if (body.modules && body.modules.length > 0) {
        for (const mod of body.modules) {
            const [moduleRow] = await db
                .insert(courseModules)
                .values({
                    courseId: course.id,
                    sortOrder: mod.sortOrder,
                    title: mod.title,
                    description: mod.description,
                })
                .returning();

            if (mod.items.length > 0) {
                for (const item of mod.items) {
                    let rejectMsg: string | null = null;
                    const metaInsert = await buildMetaInsert(
                        item,
                        body.processId,
                        new Date().toISOString(),
                        callerId,
                        msg => {
                            rejectMsg = msg;
                        },
                    );
                    if (!metaInsert) return c.json({ message: rejectMsg! }, 404);

                    const [meta] = await db.insert(metaAssignments).values(metaInsert).returning();

                    await db
                        .insert(courseItems)
                        .values({ moduleId: moduleRow.id, sortOrder: item.sortOrder, metaAssignmentId: meta.id });
                }
            }
        }
    }

    const structure = await getCourseStructure(course.id);
    return c.json(mapCourse(course, structure), 201);
};

courseAPI.safeOpenapi(createCourseSpec, createCourseHandler);

// # Get All Courses

const getAllCoursesHandler: SafeRouteHandler<typeof getAllCoursesSpec> = async c => {
    const { process_id } = c.req.valid("param");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const result = await db.select().from(courses).where(eq(courses.processId, process_id));
    const coursesWithModules = await Promise.all(
        result.map(async course => mapCourse(course, await getCourseStructure(course.id))),
    );
    return c.json(coursesWithModules, 200);
};

courseAPI.safeOpenapi(getAllCoursesSpec, getAllCoursesHandler);

// # Get Course By ID

const getCourseByIdHandler: SafeRouteHandler<typeof getCourseByIdSpec> = async c => {
    const { course_id } = c.req.valid("param");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

    if (!(await canReadCourse(c.get("userId"), course_id, course.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const structure = await getCourseStructure(course_id);
    return c.json(mapCourse(course, structure), 200);
};

courseAPI.safeOpenapi(getCourseByIdSpec, getCourseByIdHandler);

// # Update Course

const updateCourseHandler: SafeRouteHandler<typeof updateCourseSpec> = async c => {
    const { course_id } = c.req.valid("param");
    const body = c.req.valid("json");
    const callerId = c.get("userId");

    const [existing] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!existing) return c.json({ message: "Course not found" }, 404);

    if (!(await isTrainerOrAdmin(callerId, existing.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const { modules: _modules, ...courseFields } = body;
    const [updated] = await db
        .update(courses)
        .set({ ...courseFields, updatedBy: callerId })
        .where(eq(courses.id, course_id))
        .returning();

    if (body.modules) {
        const existingModules = await db
            .select({ id: courseModules.id })
            .from(courseModules)
            .where(eq(courseModules.courseId, course_id));
        if (existingModules.length > 0) {
            await db.delete(courseItems).where(
                inArray(
                    courseItems.moduleId,
                    existingModules.map(m => m.id),
                ),
            );
        }
        await db.delete(courseModules).where(eq(courseModules.courseId, course_id));

        for (const mod of body.modules) {
            const [moduleRow] = await db
                .insert(courseModules)
                .values({
                    courseId: course_id,
                    sortOrder: mod.sortOrder,
                    title: mod.title,
                    description: mod.description,
                })
                .returning();

            if (mod.items.length > 0) {
                for (const item of mod.items) {
                    let rejectMsg: string | null = null;
                    const metaInsert = await buildMetaInsert(
                        item,
                        existing.processId,
                        new Date().toISOString(),
                        callerId,
                        msg => {
                            rejectMsg = msg;
                        },
                    );
                    if (!metaInsert) return c.json({ message: rejectMsg! }, 404);

                    const [meta] = await db.insert(metaAssignments).values(metaInsert).returning();

                    await db
                        .insert(courseItems)
                        .values({ moduleId: moduleRow.id, sortOrder: item.sortOrder, metaAssignmentId: meta.id });
                }
            }
        }
    }

    const structure = await getCourseStructure(course_id);
    return c.json(mapCourse(updated, structure), 200);
};

courseAPI.safeOpenapi(updateCourseSpec, updateCourseHandler);

// # Get Assignee List

const getAssigneeListHandler: SafeRouteHandler<typeof getAssigneeListSpec> = async c => {
    const { course_id } = c.req.valid("param");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), course.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const enrollments = await db.select().from(courseEnrollments).where(eq(courseEnrollments.courseId, course_id));

    const dueDateMap = await computeEnrollmentDueDates(enrollments);
    const fallback = new Date();
    return c.json(
        enrollments.map(e => mapEnrollment(e, dueDateMap.get(e.id) ?? fallback)),
        200,
    );
};

courseAPI.safeOpenapi(getAssigneeListSpec, getAssigneeListHandler);

// # Assign Users to Course

const assignCourseHandler: SafeRouteHandler<typeof assignCourseSpec> = async c => {
    const { course_id } = c.req.valid("param");
    const body = c.req.valid("json");
    const callerId = c.get("userId");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

    if (!(await isTrainerOrAdmin(callerId, course.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const enrolledRows = await db
        .select({ userId: userProcesses.userId })
        .from(userProcesses)
        .where(and(eq(userProcesses.processId, course.processId), inArray(userProcesses.userId, body.assigneeIds)));
    const enrolledIds = new Set(enrolledRows.map(r => r.userId));

    for (const uid of body.assigneeIds) {
        if (!enrolledIds.has(uid)) {
            return c.json({ message: `User ${uid} is not enrolled in this process` }, 404);
        }
    }

    await db
        .insert(courseEnrollments)
        .values(
            body.assigneeIds.map(traineeId => ({
                courseId: course_id,
                traineeId,
                processId: course.processId,
                createdBy: callerId,
                updatedBy: callerId,
            })),
        );

    return c.body(null, 201);
};

courseAPI.safeOpenapi(assignCourseSpec, assignCourseHandler);

// # Check Title Availability

const checkCourseTitleHandler: SafeRouteHandler<typeof checkCourseTitleSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const { query } = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const existing = await db
        .select()
        .from(courses)
        .where(and(eq(courses.processId, process_id), eq(courses.title, query)))
        .limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

courseAPI.safeOpenapi(checkCourseTitleSpec, checkCourseTitleHandler);

// # Get My Enrollments

const getMyEnrollmentsHandler: SafeRouteHandler<typeof getMyEnrollmentsSpec> = async c => {
    const { process_id, user_id } = c.req.valid("param");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "User or process not found" }, 404);

    const [targetUser] = await db
        .select({ id: userProcesses.userId })
        .from(userProcesses)
        .where(eq(userProcesses.userId, user_id))
        .limit(1);
    if (!targetUser) return c.json({ message: "User or process not found" }, 404);

    const callerId = c.get("userId");
    if (user_id !== callerId && !(await isTrainerOrAdmin(callerId, process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const enrollments = await db
        .select()
        .from(courseEnrollments)
        .where(and(eq(courseEnrollments.processId, process_id), eq(courseEnrollments.traineeId, user_id)));

    const dueDateMap = await computeEnrollmentDueDates(enrollments);
    const fallback = new Date();
    return c.json(
        enrollments.map(e => mapEnrollment(e, dueDateMap.get(e.id) ?? fallback)),
        200,
    );
};

courseAPI.safeOpenapi(getMyEnrollmentsSpec, getMyEnrollmentsHandler);

// # Get All Enrollments For a Process

const getEnrollmentsByProcessHandler: SafeRouteHandler<typeof getEnrollmentsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const userId = c.get("userId");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const authorized = (await isSuperAdmin(userId)) || (await isTrainerOrAdmin(userId, process_id));
    if (!authorized) return c.json({ message: "Not authorized to access this resource." }, 403);

    const enrollments = await db.select().from(courseEnrollments).where(eq(courseEnrollments.processId, process_id));

    const dueDateMap = await computeEnrollmentDueDates(enrollments);
    const fallback = new Date();
    return c.json(
        enrollments.map(e => mapEnrollment(e, dueDateMap.get(e.id) ?? fallback)),
        200,
    );
};

courseAPI.safeOpenapi(getEnrollmentsByProcessSpec, getEnrollmentsByProcessHandler);

// # Get Enrollment By ID

const getEnrollmentByIdHandler: SafeRouteHandler<typeof getEnrollmentByIdSpec> = async c => {
    const { enrollment_id } = c.req.valid("param");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment not found" }, 404);

    const callerId = c.get("userId");
    if (enrollment.traineeId !== callerId && !(await isTrainerOrAdmin(callerId, enrollment.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const dueDateMap = await computeEnrollmentDueDates([enrollment]);
    return c.json(mapEnrollment(enrollment, dueDateMap.get(enrollment.id) ?? new Date()), 200);
};

courseAPI.safeOpenapi(getEnrollmentByIdSpec, getEnrollmentByIdHandler);

// # Get Enrollment Progress

async function getOrderedItems(courseId: string) {
    const modules = await db
        .select()
        .from(courseModules)
        .where(eq(courseModules.courseId, courseId))
        .orderBy(courseModules.sortOrder);

    if (modules.length === 0) return [];

    const moduleIds = modules.map(m => m.id);
    const items = await db
        .select()
        .from(courseItems)
        .where(inArray(courseItems.moduleId, moduleIds))
        .orderBy(courseItems.sortOrder);

    return modules.flatMap(m =>
        items.filter(i => i.moduleId === m.id).map(i => ({ ...i, moduleSortOrder: m.sortOrder })),
    );
}

const getEnrollmentProgressHandler: SafeRouteHandler<typeof getEnrollmentProgressSpec> = async c => {
    const { enrollment_id } = c.req.valid("param");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment not found" }, 404);

    const callerId = c.get("userId");
    if (enrollment.traineeId !== callerId && !(await isTrainerOrAdmin(callerId, enrollment.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const modules = await db
        .select()
        .from(courseModules)
        .where(eq(courseModules.courseId, enrollment.courseId))
        .orderBy(courseModules.sortOrder);

    const moduleIds = modules.map(m => m.id);
    const allItems = moduleIds.length
        ? await db
              .select()
              .from(courseItems)
              .where(inArray(courseItems.moduleId, moduleIds))
              .orderBy(courseItems.sortOrder)
        : [];

    // Fetch meta_assignments for all items in one query.
    const metaAssignmentIds = allItems.map(i => i.metaAssignmentId);
    const metaRows = metaAssignmentIds.length
        ? await db.select().from(metaAssignments).where(inArray(metaAssignments.id, metaAssignmentIds))
        : [];
    const metaMap = new Map(metaRows.map(m => [m.id, m]));

    // Fetch the latest attempt per item for this enrollment.
    const attemptRows = await db
        .select()
        .from(attempts)
        .where(and(eq(attempts.enrollmentId, enrollment_id), eq(attempts.type, "CourseItem")))
        .orderBy(desc(attempts.attemptNumber));
    const latestByItem = new Map<string, typeof attempts.$inferSelect>();
    for (const a of attemptRows) {
        if (a.itemId && !latestByItem.has(a.itemId)) {
            latestByItem.set(a.itemId, a);
        }
    }

    const modulesResponse = modules.map(m => ({
        id: m.id,
        courseId: m.courseId,
        sortOrder: m.sortOrder,
        title: m.title,
        description: m.description ?? undefined,
        items: allItems
            .filter(i => i.moduleId === m.id)
            .map(item => {
                const attempt = latestByItem.get(item.id);
                return {
                    id: item.id,
                    moduleId: item.moduleId,
                    sortOrder: item.sortOrder,
                    metaAssignment: mapMetaAssignment(metaMap.get(item.metaAssignmentId)!),
                    progress: attempt ? mapAttempt(attempt) : null,
                };
            }),
    }));

    const dueDateMap = await computeEnrollmentDueDates([enrollment]);
    return c.json(
        {
            enrollment: mapEnrollment(enrollment, dueDateMap.get(enrollment.id) ?? new Date()),
            modules: modulesResponse,
        },
        200,
    );
};

courseAPI.safeOpenapi(getEnrollmentProgressSpec, getEnrollmentProgressHandler);

// # Start Course Item

const startCourseItemHandler: SafeRouteHandler<typeof startCourseItemSpec> = async c => {
    const { enrollment_id, item_id } = c.req.valid("param");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment or item not found" }, 404);

    if (enrollment.traineeId !== c.get("userId")) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [item] = await db.select().from(courseItems).where(eq(courseItems.id, item_id)).limit(1);
    if (!item) return c.json({ message: "Enrollment or item not found" }, 404);

    // Resolve the meta_assignment for this item.
    const [meta] = await db
        .select()
        .from(metaAssignments)
        .where(eq(metaAssignments.id, item.metaAssignmentId))
        .limit(1);
    if (!meta) return c.json({ message: "Enrollment or item not found" }, 404);

    const orderedItems = await getOrderedItems(enrollment.courseId);
    const itemIndex = orderedItems.findIndex(i => i.id === item_id);
    if (itemIndex === -1) return c.json({ message: "Enrollment or item not found" }, 404);

    // Sequential gating: previous item's latest attempt must be Completed.
    const prevItem = itemIndex > 0 ? orderedItems[itemIndex - 1] : null;
    if (prevItem) {
        const [prevAttempt] = await db
            .select()
            .from(attempts)
            .where(
                and(
                    eq(attempts.enrollmentId, enrollment_id),
                    eq(attempts.itemId, prevItem.id),
                    eq(attempts.type, "CourseItem"),
                ),
            )
            .orderBy(desc(attempts.attemptNumber))
            .limit(1);
        if (!prevAttempt || prevAttempt.status !== "Completed") {
            return c.json({ message: "Item is locked — complete the previous item first" }, 422);
        }
    }

    // Check if there's an existing in-progress attempt.
    const [existing] = await db
        .select()
        .from(attempts)
        .where(
            and(
                eq(attempts.enrollmentId, enrollment_id),
                eq(attempts.itemId, item_id),
                eq(attempts.type, "CourseItem"),
                eq(attempts.status, "In Progress"),
            ),
        )
        .limit(1);
    if (existing) return c.json(mapAttempt(existing), 200);

    // Determine next attempt number.
    const [maxRow] = await db
        .select({ latest: max(attempts.attemptNumber) })
        .from(attempts)
        .where(and(eq(attempts.enrollmentId, enrollment_id), eq(attempts.itemId, item_id)));
    const nextAttempt = (maxRow?.latest ?? 0) + 1;

    if (meta.type === "Task" && meta.taskId) {
        if (nextAttempt > meta.maxAttempts) {
            return c.json({ message: `Maximum attempts (${meta.maxAttempts}) exceeded.` }, 422);
        }

        const [task] = await db.select().from(tasks).where(eq(tasks.id, meta.taskId)).limit(1);
        let randQuestions: string[] | undefined;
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

        const [created] = await db
            .insert(attempts)
            .values({
                type: "CourseItem",
                enrollmentId: enrollment_id,
                itemId: item_id,
                attemptNumber: nextAttempt,
                status: "In Progress",
                ...(randQuestions ? { randQuestions } : {}),
            })
            .returning();

        return c.json(mapAttempt(created), 200);
    }

    // Content item — no attempt row, just mark as completed via a Content attempt.
    // Content items don't get attempts; they're marked complete by the submit handler.
    // For start, we create a placeholder attempt for content items too, so the frontend
    // can track that the item was started.
    const [created] = await db
        .insert(attempts)
        .values({
            type: "CourseItem",
            enrollmentId: enrollment_id,
            itemId: item_id,
            attemptNumber: nextAttempt,
            status: "In Progress",
        })
        .returning();

    return c.json(mapAttempt(created), 200);
};

courseAPI.safeOpenapi(startCourseItemSpec, startCourseItemHandler);

// # Submit Course Item

const submitCourseItemHandler: SafeRouteHandler<typeof submitCourseItemSpec> = async c => {
    const { enrollment_id, item_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment or item not found" }, 404);

    if (enrollment.traineeId !== c.get("userId")) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [item] = await db.select().from(courseItems).where(eq(courseItems.id, item_id)).limit(1);
    if (!item) return c.json({ message: "Enrollment or item not found" }, 404);

    const [meta] = await db
        .select()
        .from(metaAssignments)
        .where(eq(metaAssignments.id, item.metaAssignmentId))
        .limit(1);
    if (!meta) return c.json({ message: "Enrollment or item not found" }, 404);

    // Find the latest in-progress attempt.
    const [attempt] = await db
        .select()
        .from(attempts)
        .where(
            and(
                eq(attempts.enrollmentId, enrollment_id),
                eq(attempts.itemId, item_id),
                eq(attempts.type, "CourseItem"),
                eq(attempts.status, "In Progress"),
            ),
        )
        .orderBy(desc(attempts.attemptNumber))
        .limit(1);

    if (!attempt) {
        return c.json({ message: "Item is not in progress" }, 422);
    }

    if (meta.type === "Content") {
        const [updated] = await db
            .update(attempts)
            .set({ status: "Completed", completedAt: new Date() })
            .where(eq(attempts.id, attempt.id))
            .returning();

        return c.json(mapAttempt(updated), 200);
    }

    if (meta.type === "Task") {
        if (!body.answers || body.answers.length === 0) {
            return c.json({ message: "Answers are required for task-type items" }, 422);
        }

        const [task] = await db.select().from(tasks).where(eq(tasks.id, meta.taskId!)).limit(1);
        if (!task || (task.type !== "Quiz" && task.type !== "Randomized Quiz")) {
            return c.json({ message: "Task must be a quiz type" }, 422);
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
            optionsByQuestion.set(opt.questionId, list);
        }

        let marks = 0;
        for (let i = 0; i < questionIds.length; i++) {
            const questionId = questionIds[i];
            const answer = body.answers![i];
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
        const passingPercentage = meta.passingPercentage ?? 0;
        const passed = percentageScore >= passingPercentage;

        const [updated] = await db
            .update(attempts)
            .set({
                status: passed ? "Completed" : "Failed",
                marks,
                percentageScore: String(percentageScore.toFixed(2)),
                answers: body.answers,
                completedAt: new Date(),
            })
            .where(eq(attempts.id, attempt.id))
            .returning();

        if (!passed) {
            await db
                .update(courseEnrollments)
                .set({ status: "Failed", updatedBy: c.get("userId") })
                .where(eq(courseEnrollments.id, enrollment_id));
        }

        return c.json(mapAttempt(updated), 200);
    }

    return c.json({ message: "Unknown item type" }, 422);
};

courseAPI.safeOpenapi(submitCourseItemSpec, submitCourseItemHandler);

// # Reassign Enrollment

const reassignEnrollmentHandler: SafeRouteHandler<typeof reassignEnrollmentSpec> = async c => {
    const { enrollment_id } = c.req.valid("param");
    const callerId = c.get("userId");

    const [original] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!original) return c.json({ message: "Enrollment not found" }, 404);

    if (!(await isTrainerOrAdmin(callerId, original.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    if (original.status !== "Failed") {
        return c.json({ message: "Enrollment must be in Failed status to be reassigned" }, 422);
    }

    await db
        .insert(courseEnrollments)
        .values({
            courseId: original.courseId,
            traineeId: original.traineeId,
            processId: original.processId,
            reassignedIndex: original.reassignedIndex + 1,
            createdBy: callerId,
            updatedBy: callerId,
        });

    return c.body(null, 201);
};

courseAPI.safeOpenapi(reassignEnrollmentSpec, reassignEnrollmentHandler);
