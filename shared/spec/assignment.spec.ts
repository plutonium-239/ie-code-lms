import { createRoute, z } from "@hono/zod-openapi";

import { assignmentStatusValues, assignmentTypeValues } from "../enums";
import { APITags } from "./api_tags";
import { AttemptSchema, ErrorSchema, MetaAssignmentSchema, type SpecGroup } from "./common";

// Shared Assignment Schema — standalone assignment state + embedded meta_assignment.
export const AssignmentSchema = z
    .object({
        id: z.uuid(),
        traineeId: z.uuid(),
        processId: z.uuid(),
        metaAssignment: MetaAssignmentSchema,
        status: z.enum(assignmentStatusValues),
        reassignedIndex: z.int(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("assignment");

// `AttemptSchema` from common.ts is used for attempt responses (start route).

// # Create Assignment

// this zod enum allows the discriminated union's "type" (Content/Task) field to also be typed
// earlier i was using `"Content" as typeof assignmentTypeValues[number]` but that widens the literal's type to `'Content' | 'Task'`
const _assignmentTypeValuesZod = z.enum(assignmentTypeValues);

export const createMetaAssignmentSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal(_assignmentTypeValuesZod.enum.Task),
        taskId: z.uuid(),
        title: z.string().optional(),
        maxAttempts: z.int(),
        passingPercentage: z.int(),
        isPractice: z.boolean(),
    }),
    z.object({
        type: z.literal(_assignmentTypeValuesZod.enum.Content),
        contentId: z.uuid(),
        title: z.string().optional(),
    }),
]);

const createAssignmentReqSchema = createMetaAssignmentSchema.and(
    z.object({ processId: z.uuid(), dueDate: z.iso.datetime(), traineeIds: z.uuid().array().min(1) }),
);

export const createAssignmentSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Assignments.name],
    request: { body: { content: { "application/json": { schema: createAssignmentReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments created successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Process, assignee, or referenced content/task not found",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new assignment",
});

// # Get Assignments By User

export const getAssignmentsByUserSpec = createRoute({
    method: "get",
    path: "/user/{process_id}/{user_id}",
    tags: [APITags.Assignments.name],
    request: {
        params: z.object({ process_id: z.uuid(), user_id: z.uuid() }),
        query: z.object({
            status: z.enum(assignmentStatusValues).optional(),
            query: z.string().optional(),
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments for the user",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not requesting own assignments and not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User or process not found" },
    },
    description: "Get assignments for a user within a process",
});

// # Get Assignments By Process

export const getAssignmentsByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Assignments.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z.object({ meta_assignment_id: z.uuid().optional() }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments for the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all assignments for a specific process",
});

// # Get Assignment By ID

export const getAssignmentByIdSpec = createRoute({
    method: "get",
    path: "/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: AssignmentSchema } }, description: "Assignment details" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not the assignment owner and not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
    },
    description: "Get a specific assignment by ID",
});

// # Start Assignment

export const startAssignmentSpec = createRoute({
    method: "patch",
    path: "/start/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: AttemptSchema } },
            description: "Assignment attempt started; returns the new attempt row",
        },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not the assignment owner" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Assignment is already in progress OR Max attempts exceeded.",
        },
    },
    description: "Start an assignment attempt, returning the created attempt row",
});

// # Submit Assignment

const submitAssignmentReqSchema = z.object({
    answers: z.array(z.object({ questionId: z.uuid(), selectedOptionIds: z.array(z.uuid()) })).min(1),
});

export const submitAssignmentSpec = createRoute({
    method: "patch",
    path: "/submit/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: {
        params: z.object({ assignment_id: z.uuid() }),
        body: { content: { "application/json": { schema: submitAssignmentReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema } },
            description: "Assignment submitted successfully",
        },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not the assignment owner" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Submit answers for an assignment",
});

// # Ressign Assignment

export const reassignAssignmentSpec = createRoute({
    method: "post",
    path: "/reassign/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        201: { description: "Reassigned successfully" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Reassign an existing assignment to its assignee (after failure)",
});

// # Assign Trainees

const assignTraineesReqSchema = z.object({
    metaAssignmentId: z.uuid(),
    traineeIds: z.array(z.uuid()).min(1, "At least one trainee ID is required"),
});

export const assignTraineesSpec = createRoute({
    method: "post",
    path: "/assign/",
    tags: [APITags.Assignments.name],
    request: { body: { content: { "application/json": { schema: assignTraineesReqSchema } } } },
    responses: {
        201: { description: "Trainees assigned successfully" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Assignment not found or trainee not in process",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Assign trainees to an existing assignment",
});

export const assignmentSpecs = {
    prefix: "/assignment",
    routes: [
        createAssignmentSpec,
        getAssignmentsByUserSpec,
        getAssignmentsByProcessSpec,
        getAssignmentByIdSpec,
        startAssignmentSpec,
        submitAssignmentSpec,
        reassignAssignmentSpec,
        assignTraineesSpec,
    ],
} as const satisfies SpecGroup;
