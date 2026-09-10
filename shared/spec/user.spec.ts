import { createRoute, z } from "@hono/zod-openapi";

import { userPermissionValues, userRoleValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared User Schema. No role field: roles are per-process, so they are a map rather than a
// property of the user. NOT read from the JWT — the token payload is `{ sub }` only. They come
// from the login response and from GET /user/me.
export const UserSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        email: z.email().nullable(),
        empId: z.string(),
        mobileNumber: z.string().optional(),
        permissions: z.array(z.enum(userPermissionValues)).optional(),
        profilePicture: z.string().optional(),
        createdAt: z.iso.datetime(),
    })
    .openapi("user");

// User schema with role (for process-scoped responses)
export const UserScopedToProcessSchema = UserSchema.extend({
    role: z.enum(userRoleValues),
    isBlocked: z.boolean(),
}).openapi("userWithRole");

// # Get Users By Process

export const getUsersByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Users.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z.object({
            batch_id: z.uuid().optional(),
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
            query: z.string().optional(),
            role: z.enum(userRoleValues).optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: UserScopedToProcessSchema.array() } },
            description: "List of users for the process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated users for a specific process",
});

// # Get Me

// Profile plus the caller's per-process roles. Roles are included here, and not only in the login
// response, so that (a) a client can refresh them without signing out — previously a role change
// was invisible until the next login — and (b) a service holding only a bearer token can learn
// what the caller may do, not just who they are.
const getMeResSchema = UserSchema.extend({ roles: z.record(z.string(), z.enum(userRoleValues)) }).openapi(
    "currentUser",
);

export const getMeSpec = createRoute({
    method: "get",
    path: "/me",
    tags: [APITags.Users.name],
    responses: {
        200: {
            content: { "application/json": { schema: getMeResSchema } },
            description:
                "Current user details, including a map of process id to the caller's role in that " +
                "process. The map is empty for a user enrolled in no processes.",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
    },
    description: "Get the authenticated user's own profile and per-process roles",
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
    tags: [APITags.Users.name],
    request: { body: { content: { "application/json": { schema: updateUserReqSchema } } } },
    responses: {
        200: { content: { "application/json": { schema: UserSchema } }, description: "User updated successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update user profile",
});

// # Email Availability

export const emailAvailabilitySpec = createRoute({
    method: "get",
    path: "/email",
    tags: [APITags.Users.name],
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
    tags: [APITags.Users.name],
    request: { query: z.object({ empId: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the Employee ID is available",
        },
    },
    description: "Check if an Employee ID is already registered",
});

// # Lookup Users

export const lookupUsersSpec = createRoute({
    method: "get",
    path: "/lookup",
    tags: [APITags.Users.name],
    request: {
        query: z.object({
            query: z.string().optional(),
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: UserSchema.array() } },
            description: "Matching users across all processes",
        },
    },
    description: "Search users by name, email, or employee ID across the entire system",
});

export const userSpecs = {
    prefix: "/user",
    routes: [
        getUsersByProcessSpec,
        getMeSpec,
        updateUserSpec,
        emailAvailabilitySpec,
        empIdAvailabilitySpec,
        lookupUsersSpec,
    ],
} as const satisfies SpecGroup;
