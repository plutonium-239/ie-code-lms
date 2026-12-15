import { createRoute, z } from "@hono/zod-openapi";

import { userRoleValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared User Schema (no role — role is per-process)
export const UserSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        email: z.email().nullable(),
        empId: z.string(),
        mobileNumber: z.string().optional(),
        isSuperAdmin: z.boolean(),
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
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin of this process" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated users for a specific process",
});

// # Get Me

export const getMeSpec = createRoute({
    method: "get",
    path: "/me",
    tags: [APITags.Users.name],
    responses: {
        200: { content: { "application/json": { schema: UserSchema } }, description: "Current user details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
    },
    description: "Get the authenticated user's own profile",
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
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin" },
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
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin" },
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
        403: { content: { "application/json": { schema: ErrorSchema } }, description: "Not an admin" },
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
