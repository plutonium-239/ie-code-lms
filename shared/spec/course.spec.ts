import { createRoute, z } from "@hono/zod-openapi";

import { assignmentStatusValues, assignmentTypeValues, progressStatusValues, publishStatusValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

export const ItemSchema = z.object({
    id: z.uuid(),
    moduleId: z.uuid(),
    sortOrder: z.int(),
    type: z.enum(assignmentTypeValues),
    contentId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    isPractice: z.boolean().nullable(),
});

export const ModuleSchema = z.object({
    id: z.uuid(),
    courseId: z.uuid(),
    sortOrder: z.int(),
    title: z.string(),
    description: z.string().optional(),
    items: z.array(ItemSchema),
});

// Shared Course Schema
export const CourseSchema = z
    .object({
        id: z.uuid(),
        title: z.string(),
        description: z.string().optional(),
        processId: z.uuid(),
        thumbnail: z.string().optional(),
        estimatedDuration: z.number().int().optional(),
        status: z.enum(publishStatusValues),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
        modules: z.array(ModuleSchema),
    })
    .openapi("course");

// Shared Enrollment Schema
export const EnrollmentSchema = z
    .object({
        id: z.uuid(),
        courseId: z.uuid(),
        traineeId: z.uuid(),
        processId: z.uuid(),
        createdBy: z.uuid(),
        status: z.enum(assignmentStatusValues),
        dueDate: z.iso.datetime(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("enrollment");

// # Create Course

const createModuleReqSchema = z.object({
    title: z.string(),
    description: z.string().optional(),
    sortOrder: z.int(),
    items: z.array(
        z.object({
            sortOrder: z.int(),
            type: z.enum(assignmentTypeValues),
            contentId: z.uuid().optional(),
            taskId: z.uuid().optional(),
            isPractice: z.boolean().optional(),
        }),
    ),
});

const createCourseReqSchema = CourseSchema.pick({
    title: true,
    description: true,
    processId: true,
    thumbnail: true,
}).extend({ modules: z.array(createModuleReqSchema).optional() });

export const createCourseSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Courses.name],
    request: { body: { content: { "application/json": { schema: createCourseReqSchema } } } },
    responses: {
        201: { content: { "application/json": { schema: CourseSchema } }, description: "Course created successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new course",
});

// # Get All Courses

export const getAllCoursesSpec = createRoute({
    method: "get",
    path: "/all/{process_id}",
    tags: [APITags.Courses.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: CourseSchema.array() } },
            description: "List of all courses for the process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all courses for a specific process",
});

// # Get Course By ID

export const getCourseByIdSpec = createRoute({
    method: "get",
    path: "/{course_id}",
    tags: [APITags.Courses.name],
    request: { params: z.object({ course_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: CourseSchema } }, description: "Course details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Course not found" },
    },
    description: "Get a specific course by ID",
});

// # Update Course

const updateCourseReqSchema = CourseSchema.pick({ title: true, description: true, thumbnail: true, status: true })
    .extend({ modules: z.array(createModuleReqSchema) })
    .partial();

export const updateCourseSpec = createRoute({
    method: "patch",
    path: "/update/{course_id}",
    tags: [APITags.Courses.name],
    request: {
        params: z.object({ course_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateCourseReqSchema } } },
    },
    responses: {
        200: { content: { "application/json": { schema: CourseSchema } }, description: "Course updated successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Course not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update a course by ID",
});

// # Get Assignee List

export const getAssigneeListSpec = createRoute({
    method: "get",
    path: "/assignees/{course_id}",
    tags: [APITags.Courses.name],
    request: { params: z.object({ course_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: EnrollmentSchema.array() } },
            description: "List of assignees for the course",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Course not found" },
    },
    description: "Get all assignees for a specific course",
});

// # Assign Users to Course

const assignCourseReqSchema = z.object({
    assigneeIds: z.array(z.uuid()).min(1, "At least one assignee ID is required"),
    dueDate: z.iso.datetime(),
});

export const assignCourseSpec = createRoute({
    method: "post",
    path: "/assign/{course_id}",
    tags: [APITags.Courses.name],
    request: {
        params: z.object({ course_id: z.uuid() }),
        body: { content: { "application/json": { schema: assignCourseReqSchema } } },
    },
    responses: {
        201: { description: "Users assigned to course successfully" },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Course not found or user not in process",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Assign users to a course",
});

// # Check Title Availability

export const checkCourseTitleSpec = createRoute({
    method: "get",
    path: "/check-title/{process_id}",
    tags: [APITags.Courses.name],
    request: { params: z.object({ process_id: z.uuid() }), query: z.object({ query: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the course name is available",
        },
    },
    description: "Check if a course title is available",
});

// # Get My Enrollments

export const getMyEnrollmentsSpec = createRoute({
    method: "get",
    path: "/enrollments/user/{process_id}/{user_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ process_id: z.uuid(), user_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: EnrollmentSchema.array() } }, description: "User enrollments" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User or process not found" },
    },
    description: "Get current user's course enrollments in a process",
});

// # Get All Enrollments For a Process

export const getEnrollmentsByProcessSpec = createRoute({
    method: "get",
    path: "/enrollments/process/{process_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: EnrollmentSchema.array() } },
            description: "All course enrollments in the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all course enrollments for a process (all trainees)",
});

// # Get Enrollment By ID

export const getEnrollmentByIdSpec = createRoute({
    method: "get",
    path: "/enrollment/{enrollment_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ enrollment_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: EnrollmentSchema } }, description: "Enrollment details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment not found" },
    },
    description: "Get a specific enrollment by ID",
});

// # Enrollment Item Progress Schema

export const EnrollmentItemProgressSchema = z
    .object({
        id: z.uuid(),
        enrollmentId: z.uuid(),
        moduleId: z.uuid(),
        itemId: z.uuid(),
        type: z.enum(assignmentTypeValues),
        status: z.enum(progressStatusValues),
        marks: z.number().int().optional(),
        percentageScore: z.number().optional(),
        attempt: z.int(),
        qualified: z.boolean(),
        createdAt: z.iso.datetime(),
    })
    .openapi("enrollmentItemProgress");

// # Get Enrollment Progress

const enrollmentProgressItemSchema = ItemSchema.extend({ progress: EnrollmentItemProgressSchema.nullable() });

const enrollmentProgressModuleSchema = ModuleSchema.extend({ items: z.array(enrollmentProgressItemSchema) });

export const enrollmentProgressResponseSchema = z.object({
    enrollment: EnrollmentSchema,
    modules: z.array(enrollmentProgressModuleSchema),
});

export const getEnrollmentProgressSpec = createRoute({
    method: "get",
    path: "/progress/{enrollment_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ enrollment_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: enrollmentProgressResponseSchema } },
            description: "Full progress tree for the enrollment",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment not found" },
    },
    description: "Get the full progress tree for an enrollment",
});

// # Start Course Item

export const startCourseItemSpec = createRoute({
    method: "patch",
    path: "/progress/{enrollment_id}/start/{item_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ enrollment_id: z.uuid(), item_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: EnrollmentItemProgressSchema } },
            description: "Item started successfully",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment or item not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Item is locked or already in progress",
        },
    },
    description: "Start a course item attempt",
});

// # Submit Course Item

const submitCourseItemReqSchema = z.object({
    answers: z.array(z.object({ questionId: z.uuid(), selectedOptionIds: z.array(z.uuid()) })).optional(),
});

export const submitCourseItemSpec = createRoute({
    method: "patch",
    path: "/progress/{enrollment_id}/submit/{item_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: {
        params: z.object({ enrollment_id: z.uuid(), item_id: z.uuid() }),
        body: { content: { "application/json": { schema: submitCourseItemReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: EnrollmentItemProgressSchema } },
            description: "Item submitted successfully",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment or item not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Item is not in progress or answers are invalid",
        },
    },
    description: "Submit answers for a course item or mark content as completed",
});

// # Ressign Enrollment

export const reassignEnrollmentSpec = createRoute({
    method: "post",
    path: "/reassign/{enrollment_id}",
    tags: [APITags.Courses.name, APITags.Enrollments.name],
    request: { params: z.object({ enrollment_id: z.uuid() }) },
    responses: {
        201: { description: "Reassigned successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Reassign an existing course enrollment to its assignee (after failure)",
});

export const courseSpecs = {
    prefix: "/course",
    routes: [
        createCourseSpec,
        getAllCoursesSpec,
        getCourseByIdSpec,
        updateCourseSpec,
        getAssigneeListSpec,
        assignCourseSpec,
        checkCourseTitleSpec,
        getMyEnrollmentsSpec,
        getEnrollmentsByProcessSpec,
        getEnrollmentByIdSpec,
        getEnrollmentProgressSpec,
        startCourseItemSpec,
        submitCourseItemSpec,
        reassignEnrollmentSpec,
    ],
} as const satisfies SpecGroup;
