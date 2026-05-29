import { createRoute, z } from "@hono/zod-openapi";

import { ErrorSchema } from "./common";

// Reusable Base Process Output Schema
export const ProcessSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        description: z.string(),
        metaDescription: z.string().nullable(),
        lineOfBusiness: z.array(z.string()),
        maxTrainees: z.int(),
        profilePicture: z.url(),
        bannerImage: z.url(),
        status: z.enum(["Active", "Inactive"]),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("process");

// # Create Process

export const createProcessReqSchema = ProcessSchema.pick({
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
    request: { body: { content: { "application/json": { schema: createProcessReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: ProcessSchema } },
            description: "Process created successfully",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new training process with optional banner and profile uploads",
});

// # Update Process

export const updateProcessReqSchema = ProcessSchema.pick({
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
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateProcessReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema } },
            description: "Process updated successfully",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Update a process by ID",
});

// # Get All Processes

export const getAllProcessesSpec = createRoute({
    method: "get",
    path: "/all",
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema.array() } },
            description: "List of all processes",
        },
    },
    description: "Get all processes (Admin view)",
});

// # Get User Processes

export const getProcessesByUserSpec = createRoute({
    method: "get",
    path: "/user-processes/{user_id}",
    request: { params: z.object({ user_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: ProcessSchema.array() } },
            description: "List of processes assigned to the user",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all processes enrolled/assigned to a specific user",
});

// # Get Process By ID

export const getProcessByIdSpec = createRoute({
    method: "get",
    path: "/{process_id}",
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: ProcessSchema } }, description: "Process details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get a specific process by its ID",
});

// : does this make sense here? since this is operating on users, it should be (already is) in the users api
//
// // # Get Process Users
//
// const MinimalUserSchema = z.object({
//   id: z.uuid(),
//   name: z.string(),
//   email: z.email(),
//   empId: z.string(),
//   role: z.enum(["Admin", "Trainer", "Trainee"]),
// });
// export const getProcessUsersSpec = createRoute({
//   method: "get",
//   path: "/users/{process_id}",
//   request: { params: z.object({ process_id: z.uuid() }) },
//   responses: {
//     200: {
//       content: { "application/json": { schema: MinimalUserSchema.array() } },
//       description: "List of users enrolled in the process",
//     },
//     404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
//   },
//   description: "Get all users assigned to a process",
// });

// # Add Users to Process

export const addUsersToProcessReqSchema = z.object({
    userIds: z.array(z.uuid()).min(1, "At least one user ID is required"),
});

export const addUsersToProcessSpec = createRoute({
    method: "post",
    path: "/users/{process_id}",
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: addUsersToProcessReqSchema } } },
    },
    responses: {
        201: { description: "Users successfully added to the process" }, // Empty 201 response
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or Users not found" },
    },
    description: "Assign one or more users to a process",
});

// # Get Process Asset Counts (Stats)

export const getProcessStatsSpec = createRoute({
    method: "get",
    path: "/stats/{process_id}",
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: {
                "application/json": {
                    schema: z.object({
                        contentCount: z.int(),
                        taskCount: z.int(),
                        courseCount: z.int(),
                        assignmentCount: z.int(),
                    }),
                },
            },
            description: "Asset counts for the process dashboard",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get total counts of content, tasks, courses, and assignments for a process",
});

// # Block/Unblock User in Process

export const blockUserReqSchema = z.object({ action: z.enum(["block", "unblock"]) });

export const blockUserSpec = createRoute({
    method: "patch",
    path: "/users/block/{process_id}/{user_id}",
    request: {
        params: z.object({ process_id: z.uuid(), user_id: z.uuid() }),
        body: { content: { "application/json": { schema: blockUserReqSchema } } },
    },
    responses: {
        204: { description: "User block status updated successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or User not found" },
    },
    description: "Toggle block/unblock status for a user within a specific process",
});
