import {
    assignCourseSpec,
    checkCourseTitleSpec,
    CourseSchema,
    createCourseSpec,
    EnrollmentItemProgressSchema,
    EnrollmentSchema,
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
import { and, eq, inArray, sum } from "drizzle-orm";
import { z } from "zod";

import { db } from "../db/client.ts";
import { contents, questionOptions, questions } from "../db/schema/content_questions.ts";
import { taskQuestions, userProcesses } from "../db/schema/jointables.ts";
import {
    courseEnrollments,
    courseItems,
    courseModules,
    courses,
    enrollmentItemProgress,
    tasks,
} from "../db/schema/tasks_assignments_courses.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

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
            isPractice: item.isPractice,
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

function mapEnrollment(enrollment: typeof courseEnrollments.$inferSelect): z.infer<typeof EnrollmentSchema> {
    return {
        id: enrollment.id,
        courseId: enrollment.courseId,
        traineeId: enrollment.traineeId,
        processId: enrollment.processId,
        createdBy: enrollment.createdBy,
        status: enrollment.status,
        dueDate: enrollment.dueDate.toISOString(),
        createdAt: enrollment.createdAt.toISOString(),
        updatedAt: enrollment.updatedAt.toISOString(),
    };
}

function mapItemProgress(
    itemProgress: typeof enrollmentItemProgress.$inferSelect,
): z.infer<typeof EnrollmentItemProgressSchema> {
    return {
        ...itemProgress,
        marks: itemProgress.marks ?? undefined,
        percentageScore: itemProgress.percentageScore ? Number(itemProgress.percentageScore) : undefined,
        qualified: itemProgress.qualified ?? false,
        createdAt: itemProgress.createdAt.toISOString(),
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
                            isPractice: item.type === "Task" ? (item.isPractice ?? false) : null,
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
        .set({ ...courseFields, updatedBy: c.get("userId") })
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
                await db
                    .insert(courseItems)
                    .values(
                        mod.items.map(item => ({
                            moduleId: moduleRow.id,
                            sortOrder: item.sortOrder,
                            type: item.type,
                            contentId: item.contentId ?? null,
                            taskId: item.taskId ?? null,
                            isPractice: item.type === "Task" ? (item.isPractice ?? false) : null,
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

    const enrollments = await db.select().from(courseEnrollments).where(eq(courseEnrollments.courseId, course_id));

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

    await db
        .insert(courseEnrollments)
        .values(
            body.assigneeIds.map(traineeId => ({
                courseId: course_id,
                traineeId,
                processId: course.processId,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
                dueDate: new Date(body.dueDate),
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

// ── Get All Enrollments For a Process ───────────────────

const getEnrollmentsByProcessHandler: SafeRouteHandler<typeof getEnrollmentsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const userId = c.get("userId");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [user] = await db.select({ permissions: users.permissions }).from(users).where(eq(users.id, userId)).limit(1);
    const permissions = user?.permissions ?? [];

    const authorized = permissions.includes("All") || (await isTrainerOrAdmin(userId, process_id));
    if (!authorized) return c.json({ message: "Not authorized to access this resource." }, 403);

    const enrollments = await db.select().from(courseEnrollments).where(eq(courseEnrollments.processId, process_id));

    return c.json(enrollments.map(mapEnrollment), 200);
};

courseAPI.safeOpenapi(getEnrollmentsByProcessSpec, getEnrollmentsByProcessHandler);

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

// ── Get Enrollment Progress ─────────────────────────────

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

    const progressRows = await db
        .select()
        .from(enrollmentItemProgress)
        .where(eq(enrollmentItemProgress.enrollmentId, enrollment_id));
    const progressByItem = new Map(progressRows.map(p => [p.itemId, p]));

    const modulesResponse = modules.map(m => ({
        id: m.id,
        courseId: m.courseId,
        sortOrder: m.sortOrder,
        title: m.title,
        description: m.description ?? undefined,
        items: allItems
            .filter(i => i.moduleId === m.id)
            .map(item => {
                const progress = progressByItem.get(item.id);
                return {
                    id: item.id,
                    moduleId: item.moduleId,
                    sortOrder: item.sortOrder,
                    type: item.type,
                    contentId: item.contentId ?? undefined,
                    taskId: item.taskId ?? undefined,
                    isPractice: item.isPractice,
                    progress: progress ? mapItemProgress(progress) : null,
                };
            }),
    }));

    return c.json({ enrollment: mapEnrollment(enrollment), modules: modulesResponse }, 200);
};

courseAPI.safeOpenapi(getEnrollmentProgressSpec, getEnrollmentProgressHandler);

// ── Start Course Item ───────────────────────────────────

const startCourseItemHandler: SafeRouteHandler<typeof startCourseItemSpec> = async c => {
    const { enrollment_id, item_id } = c.req.valid("param");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment or item not found" }, 404);

    const [item] = await db.select().from(courseItems).where(eq(courseItems.id, item_id)).limit(1);
    if (!item) return c.json({ message: "Enrollment or item not found" }, 404);

    const orderedItems = await getOrderedItems(enrollment.courseId);
    const itemIndex = orderedItems.findIndex(i => i.id === item_id);
    if (itemIndex === -1) return c.json({ message: "Enrollment or item not found" }, 404);

    const prevItem = itemIndex > 0 ? orderedItems[itemIndex - 1] : null;
    if (prevItem) {
        const [prevProgress] = await db
            .select()
            .from(enrollmentItemProgress)
            .where(
                and(
                    eq(enrollmentItemProgress.enrollmentId, enrollment_id),
                    eq(enrollmentItemProgress.itemId, prevItem.id),
                ),
            )
            .limit(1);
        if (!prevProgress || prevProgress.status !== "Completed") {
            return c.json({ message: "Item is locked — complete the previous item first" }, 422);
        }
    }

    const [existing] = await db
        .select()
        .from(enrollmentItemProgress)
        .where(and(eq(enrollmentItemProgress.enrollmentId, enrollment_id), eq(enrollmentItemProgress.itemId, item_id)))
        .limit(1);

    let randQuestions: string[] | undefined;

    if (item.type === "Task" && item.taskId) {
        const [task] = await db.select().from(tasks).where(eq(tasks.id, item.taskId)).limit(1);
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

    if (existing) {
        if (existing.status === "In Progress") {
            return c.json({ message: "Item is already in progress" }, 422);
        }
        const [updated] = await db
            .update(enrollmentItemProgress)
            .set({ status: "In Progress", attempt: existing.attempt + 1, ...(randQuestions ? { randQuestions } : {}) })
            .where(eq(enrollmentItemProgress.id, existing.id))
            .returning();

        return c.json(mapItemProgress(updated), 200);
    }

    const [created] = await db
        .insert(enrollmentItemProgress)
        .values({
            enrollmentId: enrollment_id,
            moduleId: item.moduleId,
            itemId: item_id,
            type: item.type,
            status: "In Progress",
            attempt: 1,
            ...(randQuestions ? { randQuestions } : {}),
        })
        .returning();

    return c.json(mapItemProgress(created), 200);
};

courseAPI.safeOpenapi(startCourseItemSpec, startCourseItemHandler);

// ── Submit Course Item ──────────────────────────────────

const submitCourseItemHandler: SafeRouteHandler<typeof submitCourseItemSpec> = async c => {
    const { enrollment_id, item_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [enrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!enrollment) return c.json({ message: "Enrollment or item not found" }, 404);

    const [item] = await db.select().from(courseItems).where(eq(courseItems.id, item_id)).limit(1);
    if (!item) return c.json({ message: "Enrollment or item not found" }, 404);

    const [progress] = await db
        .select()
        .from(enrollmentItemProgress)
        .where(and(eq(enrollmentItemProgress.enrollmentId, enrollment_id), eq(enrollmentItemProgress.itemId, item_id)))
        .limit(1);

    if (!progress || progress.status !== "In Progress") {
        return c.json({ message: "Item is not in progress" }, 422);
    }

    if (item.type === "Content") {
        const [updated] = await db
            .update(enrollmentItemProgress)
            .set({ status: "Completed", qualified: true })
            .where(eq(enrollmentItemProgress.id, progress.id))
            .returning();

        return c.json(mapItemProgress(updated), 200);
    }

    if (item.type === "Task") {
        if (!body.answers || body.answers.length === 0) {
            return c.json({ message: "Answers are required for task-type items" }, 422);
        }

        const [task] = await db.select().from(tasks).where(eq(tasks.id, item.taskId!)).limit(1);
        if (!task || (task.type !== "Quiz" && task.type !== "Randomized Quiz")) {
            return c.json({ message: "Task must be a quiz type" }, 422);
        }

        let questionIds: string[];
        if (progress.randQuestions && progress.randQuestions.length > 0) {
            questionIds = progress.randQuestions;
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
                if (question.maxMarks) marks += question.maxMarks;
            }
        }

        const maxMarks = task.maxMarks ?? questionRows.reduce((sum, q) => sum + (q.maxMarks ?? 0), 0);
        const percentageScore = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
        const passingPercentage = task.passingPercentage ?? 0;
        const passed = percentageScore >= passingPercentage;

        const [updated] = await db
            .update(enrollmentItemProgress)
            .set({
                status: passed ? "Completed" : "Failed",
                marks,
                percentageScore: String(percentageScore.toFixed(2)),
                qualified: passed,
                submittedAnswers: body.answers,
            })
            .where(eq(enrollmentItemProgress.id, progress.id))
            .returning();

        // If any course item fails, the trainee should not be able to progress
        if (!passed) {
            await db
                .update(courseEnrollments)
                .set({ status: "Failed", updatedBy: c.get("userId") })
                .where(eq(courseEnrollments.id, enrollment_id));
        }

        return c.json(mapItemProgress(updated), 200);
    }

    return c.json({ message: "Unknown item type" }, 422);
};

courseAPI.safeOpenapi(submitCourseItemSpec, submitCourseItemHandler);

// ── Reassign Enrollment ─────────────────────────────────

const reassignEnrollmentHandler: SafeRouteHandler<typeof reassignEnrollmentSpec> = async c => {
    const { enrollment_id } = c.req.valid("param");

    const [original] = await db
        .select()
        .from(courseEnrollments)
        .where(eq(courseEnrollments.id, enrollment_id))
        .limit(1);
    if (!original) return c.json({ message: "Enrollment not found" }, 404);

    if (original.status !== "Failed") {
        return c.json({ message: "Enrollment must be in Failed status to be reassigned" }, 422);
    }

    await db
        .insert(courseEnrollments)
        .values({
            courseId: original.courseId,
            traineeId: original.traineeId,
            processId: original.processId,
            dueDate: original.dueDate,
            reassignedIndex: original.reassignedIndex + 1,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        });

    return c.body(null, 201);
};

courseAPI.safeOpenapi(reassignEnrollmentSpec, reassignEnrollmentHandler);
