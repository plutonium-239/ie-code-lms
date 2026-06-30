import { and, eq, inArray, sum } from "drizzle-orm";

import { db } from "../db/client.ts";
import { contents } from "../db/schema/content_questions.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import {
    courseEnrollments,
    courseItems,
    courseModules,
    courses,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";
import {
    assignCourseSpec,
    checkCourseTitleSpec,
    createCourseSpec,
    getAllCoursesSpec,
    getAssigneeListSpec,
    getCourseByIdSpec,
    getEnrollmentByIdSpec,
    getMyEnrollmentsSpec,
    updateCourseSpec,
} from "@lms/shared/spec/course.spec";

export const courseAPI = new SafeOpenAPIHono();

// ── Helpers ─────────────────────────────────────────────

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

    const contentIds = items.filter(i => i.contentId).map(i => i.contentId!);
    const taskIds = items.filter(i => i.taskId).map(i => i.taskId!);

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
            type: item.type,
            contentId: item.contentId ?? undefined,
            taskId: item.taskId ?? undefined,
        })),
    }));

    return { modules: mappedModules, estimatedDuration };
}

function mapCourse(
    row: typeof courses.$inferSelect,
    structure: Awaited<ReturnType<typeof getCourseStructure>>,
) {
    return {
        id: row.id,
        title: row.title,
        description: row.description ?? undefined,
        processId: row.processId,
        thumbnail: row.thumbnail ?? undefined,
        estimatedDuration: structure.estimatedDuration || undefined,
        status: row.status,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        modules: structure.modules,
    };
}

function mapEnrollment(row: typeof courseEnrollments.$inferSelect) {
    return {
        id: row.id,
        courseId: row.courseId,
        traineeId: row.traineeId,
        processId: row.processId,
        createdBy: row.createdBy,
        status: row.status,
        dueDate: row.dueDate,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

// ── Create Course ───────────────────────────────────────

const createCourseHandler: SafeRouteHandler<typeof createCourseSpec> = async c => {
    const body = c.req.valid("json");

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [course] = await db
        .insert(courses)
        .values({
            title: body.title,
            description: body.description,
            processId: body.processId,
            thumbnail: body.thumbnail,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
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
                await db
                    .insert(courseItems)
                    .values(
                        mod.items.map(item => ({
                            moduleId: moduleRow.id,
                            sortOrder: item.sortOrder,
                            type: item.type,
                            contentId: item.contentId ?? null,
                            taskId: item.taskId ?? null,
                        })),
                    );
            }
        }
    }

    const structure = await getCourseStructure(course.id);
    return c.json(mapCourse(course, structure), 201);
};

courseAPI.safeOpenapi(createCourseSpec, createCourseHandler);

// ── Get All Courses ─────────────────────────────────────

const getAllCoursesHandler: SafeRouteHandler<typeof getAllCoursesSpec> = async c => {
    const { process_id } = c.req.valid("param");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const result = await db.select().from(courses).where(eq(courses.processId, process_id));
    const coursesWithModules = await Promise.all(
        result.map(async course => mapCourse(course, await getCourseStructure(course.id))),
    );
    return c.json(coursesWithModules, 200);
};

courseAPI.safeOpenapi(getAllCoursesSpec, getAllCoursesHandler);

// ── Get Course By ID ────────────────────────────────────

const getCourseByIdHandler: SafeRouteHandler<typeof getCourseByIdSpec> = async c => {
    const { course_id } = c.req.valid("param");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

    const structure = await getCourseStructure(course_id);
    return c.json(mapCourse(course, structure), 200);
};

courseAPI.safeOpenapi(getCourseByIdSpec, getCourseByIdHandler);

// ── Update Course ───────────────────────────────────────

const updateCourseHandler: SafeRouteHandler<typeof updateCourseSpec> = async c => {
    const { course_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!existing) return c.json({ message: "Course not found" }, 404);

    const { modules: _modules, ...courseFields } = body;
    const [updated] = await db
        .update(courses)
        .set({
            ...courseFields,
            updatedBy: c.get("userId"),
        })
        .where(eq(courses.id, course_id))
        .returning();

    if (body.modules) {
        const existingModules = await db
            .select({ id: courseModules.id })
            .from(courseModules)
            .where(eq(courseModules.courseId, course_id));
        if (existingModules.length > 0) {
            await db
                .delete(courseItems)
                .where(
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
                await db
                    .insert(courseItems)
                    .values(
                        mod.items.map(item => ({
                            moduleId: moduleRow.id,
                            sortOrder: item.sortOrder,
                            type: item.type,
                            contentId: item.contentId ?? null,
                            taskId: item.taskId ?? null,
                        })),
                    );
            }
        }
    }

    const structure = await getCourseStructure(course_id);
    return c.json(mapCourse(updated, structure), 200);
};

courseAPI.safeOpenapi(updateCourseSpec, updateCourseHandler);

// ── Get Assignee List ───────────────────────────────────

const getAssigneeListHandler: SafeRouteHandler<typeof getAssigneeListSpec> = async c => {
    const { course_id } = c.req.valid("param");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

    const enrollments = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.courseId, course_id));

    return c.json(enrollments.map(mapEnrollment), 200);
};

courseAPI.safeOpenapi(getAssigneeListSpec, getAssigneeListHandler);

// ── Assign Users to Course ──────────────────────────────

const assignCourseHandler: SafeRouteHandler<typeof assignCourseSpec> = async c => {
    const { course_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [course] = await db.select().from(courses).where(eq(courses.id, course_id)).limit(1);
    if (!course) return c.json({ message: "Course not found" }, 404);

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

    await db.insert(courseEnrollments).values(
        body.assigneeIds.map(traineeId => ({
            courseId: course_id,
            traineeId,
            processId: course.processId,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
            dueDate: body.dueDate,
        })),
    );

    return c.body(null, 201);
};

courseAPI.safeOpenapi(assignCourseSpec, assignCourseHandler);

// ── Check Title Availability ────────────────────────────

const checkCourseTitleHandler: SafeRouteHandler<typeof checkCourseTitleSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const { query } = c.req.valid("query");

    const existing = await db
        .select()
        .from(courses)
        .where(and(eq(courses.processId, process_id), eq(courses.title, query)))
        .limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

courseAPI.safeOpenapi(checkCourseTitleSpec, checkCourseTitleHandler);

// ── Get My Enrollments ──────────────────────────────────

const getMyEnrollmentsHandler: SafeRouteHandler<typeof getMyEnrollmentsSpec> = async c => {
    const { process_id, user_id } = c.req.valid("param");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "User or process not found" }, 404);

    const [user] = await db.select().from(users).where(eq(users.id, user_id)).limit(1);
    if (!user) return c.json({ message: "User or process not found" }, 404);

    const enrollments = await db
        .select()
        .from(courseEnrollments)
        .where(and(eq(courseEnrollments.processId, process_id), eq(courseEnrollments.traineeId, user_id)));

    return c.json(enrollments.map(mapEnrollment), 200);
};

courseAPI.safeOpenapi(getMyEnrollmentsSpec, getMyEnrollmentsHandler);

// ── Get Enrollment By ID ────────────────────────────────

const getEnrollmentByIdHandler: SafeRouteHandler<typeof getEnrollmentByIdSpec> = async c => {
    const { enrollment_id } = c.req.valid("param");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment not found" }, 404);

    return c.json(mapEnrollment(enrollment), 200);
};

courseAPI.safeOpenapi(getEnrollmentByIdSpec, getEnrollmentByIdHandler);
