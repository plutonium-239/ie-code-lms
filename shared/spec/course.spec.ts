import { createRoute, z } from "@hono/zod-openapi";

import { assignmentStatusValues, assignmentTypeValues, publishStatusValues } from "../enums";
import { ErrorSchema } from "./common";

export const ItemSchema = z.object({
    id: z.uuid(),
    module_id: z.uuid(),
    sort_order: z.int(),
    type: z.enum(assignmentTypeValues),
    content_id: z.uuid().optional(),
    task_id: z.uuid().optional(),
});

export const ModuleSchema = z.object({
    id: z.uuid(),
    course_id: z.uuid(),
    sort_order: z.int(),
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
        assignedBy: z.uuid(),
        status: z.enum(assignmentStatusValues),
        startedAt: z.iso.datetime().optional(),
        completedAt: z.iso.datetime().optional(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("enrollment");

// # Create Course

const createCourseReqSchema = CourseSchema.pick({
    title: true,
    description: true,
    processId: true,
    thumbnail: true,
    estimatedDuration: true,
    modules: true,
});

export const createCourseSpec = createRoute({
    method: "post",
    path: "/create",
    request: { body: { content: { "application/json": { schema: createCourseReqSchema } } } },
    responses: {
        201: { content: { "application/json": { schema: CourseSchema } }, description: "Course created successfully" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new course",
});

// # Get All Courses

export const getAllCoursesSpec = createRoute({
    method: "get",
    path: "/all/{process_id}",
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
    request: { params: z.object({ course_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: CourseSchema } }, description: "Course details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Course not found" },
    },
    description: "Get a specific course by ID",
});

// # Update Course

const updateCourseReqSchema = CourseSchema.pick({
    title: true,
    description: true,
    thumbnail: true,
    estimatedDuration: true,
    status: true,
    modules: true,
}).partial();

export const updateCourseSpec = createRoute({
    method: "patch",
    path: "/update/{course_id}",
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
});

export const assignCourseSpec = createRoute({
    method: "post",
    path: "/assign/{course_id}",
    request: {
        params: z.object({ course_id: z.uuid() }),
        body: { content: { "application/json": { schema: assignCourseReqSchema } } },
    },
    responses: {
        201: { description: "Users assigned to course successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Course not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Assign users to a course",
});

// # Check Title Availability

export const checkCourseTitleSpec = createRoute({
    method: "get",
    path: "/check-title",
    request: { query: z.object({ query: z.string() }) },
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
    path: "/enrollments/{process_id}/{user_id}",
    request: { params: z.object({ process_id: z.uuid(), user_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: EnrollmentSchema.array() } }, description: "User enrollments" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User or process not found" },
    },
    description: "Get current user's course enrollments in a process",
});

// # Get Enrollment By ID

export const getEnrollmentByIdSpec = createRoute({
    method: "get",
    path: "/enrollment/{enrollment_id}",
    request: { params: z.object({ enrollment_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: EnrollmentSchema } }, description: "Enrollment details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Enrollment not found" },
    },
    description: "Get a specific enrollment by ID",
});
