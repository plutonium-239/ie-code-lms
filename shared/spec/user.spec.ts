import { createRoute, z } from "@hono/zod-openapi";

import { ErrorSchema } from "./common";

// Shared User Schema
export const UserSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        email: z.email(),
        empId: z.string(),
        role: z.enum(["Admin", "Trainer", "Trainee"]),
        mobileNumber: z.string().optional(),
        permissions: z.array(z.enum(["Add Users", "Assign Tasks", "Review Tasks", "Add Content", "All"])).optional(),
        profilePicture: z.string().optional(),
        status: z.enum(["Active", "Inactive"]).optional(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("user");

// # Create User

const createUserReqSchema = UserSchema.pick({
    name: true,
    email: true,
    empId: true,
    role: true,
    mobileNumber: true,
    permissions: true,
}).extend({ processId: z.array(z.uuid()).optional(), password: z.string().optional() });

export const createUserSpec = createRoute({
    method: "post",
    path: "/create",
    request: { body: { content: { "application/json": { schema: createUserReqSchema } } } },
    responses: {
        201: { content: { "application/json": { schema: UserSchema } }, description: "User created successfully" },
        409: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "User with this email or Employee ID already exists",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new user",
});

// # Get Users By Process

export const getUsersByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z.object({
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
            query: z.string().optional(),
            role: z.enum(["Admin", "Trainer", "Trainee"]).optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: UserSchema.array() } },
            description: "List of users for the process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated users for a specific process",
});

// # Get Me

export const getMeSpec = createRoute({
    method: "get",
    path: "/me/{process_id}/{user_id}",
    request: { params: z.object({ process_id: z.uuid(), user_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: UserSchema } }, description: "Current user details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
    },
    description: "Get current user details within a process",
});

// # Update User

const updateUserReqSchema = UserSchema.pick({
    name: true,
    email: true,
    mobileNumber: true,
    profilePicture: true,
}).partial();

export const updateUserSpec = createRoute({
    method: "patch",
    path: "/update",
    request: { body: { content: { "application/json": { schema: updateUserReqSchema } } } },
    responses: {
        200: { content: { "application/json": { schema: UserSchema } }, description: "User updated successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update user profile",
});

// # Get User Role

export const getUserRoleSpec = createRoute({
    method: "get",
    path: "/role/{process_id}/{user_id}",
    request: { params: z.object({ process_id: z.uuid(), user_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ role: z.enum(["Admin", "Trainer", "Trainee"]) }) } },
            description: "User role in process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User or process not found" },
    },
    description: "Get the role of a user within a specific process",
});

// # Email Availability

export const emailAvailabilitySpec = createRoute({
    method: "get",
    path: "/email",
    request: { query: z.object({ email: z.email() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the email is available",
        },
    },
    description: "Check if an email address is already registered",
});

// # EmpId Availability

export const empIdAvailabilitySpec = createRoute({
    method: "get",
    path: "/empid",
    request: { query: z.object({ empId: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the Employee ID is available",
        },
    },
    description: "Check if an Employee ID is already registered",
});
