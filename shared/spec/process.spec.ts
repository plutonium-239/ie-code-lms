import { createRoute, z } from "@hono/zod-openapi";

import { processStatusValues, userRoleValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Reusable Base Process Output Schema
export const ProcessSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        code: z.string(),
        description: z.string().nullable(),
        metaDescription: z.string().nullable(),
        lineOfBusiness: z.array(z.string()).nullable(),
        maxTrainees: z.int().nullable(),
        profilePicture: z.string().nullable(),
        bannerImage: z.string().nullable(),
        status: z.enum(processStatusValues),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("process");

// # Create Process

const createProcessReqSchema = ProcessSchema.pick({
    name: true,
    description: true,
    metaDescription: true,
    lineOfBusiness: true,
    maxTrainees: true,
    profilePicture: true,
    bannerImage: true,
});

export const createProcessSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Processes.name],
    request: { body: { content: { "application/json": { schema: createProcessReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: ProcessSchema } },
            description: "Process created successfully",
        },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not a super admin" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new training process with optional banner and profile uploads",
});

// # Update Process

const updateProcessReqSchema = ProcessSchema.pick({
    name: true,
    description: true,
    metaDescription: true,
    lineOfBusiness: true,
    maxTrainees: true,
    profilePicture: true,
    bannerImage: true,
    status: true,
}).partial();

export const updateProcessSpec = createRoute({
    method: "patch",
    path: "/update/{process_id}",
    tags: [APITags.Processes.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateProcessReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema } },
            description: "Process updated successfully",
        },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin of this process" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Update a process by ID",
});

// # Get All Processes

export const getAllProcessesSpec = createRoute({
    method: "get",
    path: "/all",
    tags: [APITags.Processes.name],
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema.array() } },
            description: "List of all processes",
        },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not a super admin" },
    },
    description: "Get all processes (Admin view)",
});

// # Get User Processes

export const getProcessesByUserSpec = createRoute({
    method: "get",
    path: "/user-processes/{user_id}",
    tags: [APITags.Processes.name],
    request: { params: z.object({ user_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema.array() } },
            description: "List of processes assigned to the user",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not requesting own processes and not an admin",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
    },
    description: "Get all processes enrolled/assigned to a specific user",
});

// # Get Process By ID

export const getProcessByIdSpec = createRoute({
    method: "get",
    path: "/{process_id}",
    tags: [APITags.Processes.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: ProcessSchema } }, description: "Process details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get a specific process by its ID",
});

// # Create a Batch

export const BatchSpec = z.object({
    id: z.uuid(),
    name: z.string(),
    processId: z.uuid(),
    startDate: z.iso.date().nullable(),
    userCount: z.int(),
    createdAt: z.iso.datetime(),
});

const createBatchReqSchema = BatchSpec.pick({ name: true, startDate: true });

export const createBatchInProcessSpec = createRoute({
    method: "post",
    path: "/batch/create/{process_id}",
    tags: [APITags.Processes.name, APITags.Batches.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: createBatchReqSchema } } },
    },
    responses: {
        201: { description: "Batch created successfully" }, // Empty 201 response
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Create a batch in a process",
});

// # Get all Batches

export const getBatchesByProcessSpec = createRoute({
    method: "get",
    path: "/batch/{process_id}",
    tags: [APITags.Processes.name, APITags.Batches.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: BatchSpec.array() } }, description: "All batches fetched" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all batches for a process",
});

// # Add Users to Batch

const enrollmentSchema = z.object({ userId: z.uuid(), role: z.enum(userRoleValues) });
const addUsersToBatchReqSchema = z.object({
    enrollments: enrollmentSchema.array().min(1, "At least one enrollment is required"),
});

export const addUsersToProcessSpec = createRoute({
    method: "post",
    path: "/users/{batch_id}",
    tags: [APITags.Processes.name, APITags.Batches.name],
    request: {
        params: z.object({ batch_id: z.uuid() }),
        body: { content: { "application/json": { schema: addUsersToBatchReqSchema } } },
    },
    responses: {
        201: { description: "Users successfully added to the batch" }, // Empty 201 response
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin of this process" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch or Users not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Attempting to enroll a super admin with a non-Admin role",
        },
    },
    description: "Assign one or more users to a batch with a role",
});

// # Enroll Users Directly into Process

const directEnrollReqSchema = z.object({
    enrollments: z
        .object({ userId: z.uuid(), role: z.enum(["Admin", "Trainer"]) })
        .array()
        .min(1, "At least one enrollment is required"),
});

export const directEnrollSpec = createRoute({
    method: "post",
    path: "/enroll/{process_id}",
    tags: [APITags.Processes.name, APITags.Batches.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: directEnrollReqSchema } } },
    },
    responses: {
        201: { description: "Users successfully enrolled" },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin of this process" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or Users not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Attempting to enroll a super admin with a non-Admin role",
        },
    },
    description: "Enroll one or more users directly into a process (without a batch)",
});

// # Get Process Asset Counts (Stats)

const processStatsSchema = z.object({
    contentCount: z.int(),
    taskCount: z.int(),
    courseCount: z.int(),
    assignmentCount: z.int(),
});

export const getProcessStatsSpec = createRoute({
    method: "get",
    path: "/stats/{process_id}",
    tags: [APITags.Processes.name, APITags.Stats.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: processStatsSchema } },
            description: "Asset counts for the process dashboard",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get total counts of content, tasks, courses, and assignments for a process",
});

// # Block/Unblock User in Process

const blockUserReqSchema = z.object({ action: z.enum(["block", "unblock"]) });

export const blockUserSpec = createRoute({
    method: "patch",
    path: "/users/block/{process_id}/{user_id}",
    tags: [APITags.Processes.name],
    request: {
        params: z.object({ process_id: z.uuid(), user_id: z.uuid() }),
        body: { content: { "application/json": { schema: blockUserReqSchema } } },
    },
    responses: {
        204: { description: "User block status updated successfully" },
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin of this process" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or User not found" },
    },
    description: "Toggle block/unblock status for a user within a specific process",
});

export const processSpecs = {
    prefix: "/process",
    routes: [
        createProcessSpec,
        updateProcessSpec,
        getAllProcessesSpec,
        getProcessesByUserSpec,
        getProcessByIdSpec,
        createBatchInProcessSpec,
        getBatchesByProcessSpec,
        addUsersToProcessSpec,
        directEnrollSpec,
        getProcessStatsSpec,
        blockUserSpec,
    ],
} as const satisfies SpecGroup;
