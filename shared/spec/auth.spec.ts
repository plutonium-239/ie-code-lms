import { createRoute } from "@hono/zod-openapi";
import { z } from "zod";

import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";
import { UserSchema } from "./user.spec";

// # register

const registerReqSchema = UserSchema.pick({
    name: true,
    email: true,
    empId: true,
    mobileNumber: true,
    permissions: true,
});

export const registerSpec = createRoute({
    method: "post",
    path: "/register",
    tags: [APITags.Auth.name],
    request: { body: { content: { "application/json": { schema: registerReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: z.object({ id: z.uuid() }) } },
            description: "A new user is registered successfully. Returns the new user's ID.",
        },
        409: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "A user with this Employee ID already exists",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Register a new user (admin only). Password is set to <EMPID>@IE by default.",
});

// # login

const loginReqSchema = z.object({ empId: z.string(), password: z.string() });

export const loginSpec = createRoute({
    method: "post",
    path: "/login",
    tags: [APITags.Auth.name],
    request: { body: { content: { "application/json": { schema: loginReqSchema } } } },
    responses: {
        200: {
            content: {
                "application/json": {
                    schema: z.object({ roles: z.record(z.string(), z.string()), isTempPassword: z.boolean() }),
                },
            },
            description:
                "Login successful. JWT is set as an HttpOnly, Secure, SameSite=Strict cookie. `isTempPassword` is true when the user has not yet changed their initial password.",
        },
        401: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Invalid employee ID or password",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description:
        "Authenticate a user by employee ID. JWT is set as an HttpOnly cookie; roles are returned in the body.",
});

// # logout

export const logoutSpec = createRoute({
    method: "post",
    path: "/logout",
    tags: [APITags.Auth.name],
    responses: { 204: { description: "Logout successful. Auth cookie cleared." } },
    description: "Clear the authentication cookie, ending the session.",
});

// # forgot password

const forgotPasswordReqSchema = z.object({ empId: z.string() });

export const forgotPasswordSpec = createRoute({
    method: "post",
    path: "/forgot-password",
    tags: [APITags.Auth.name],
    request: { body: { content: { "application/json": { schema: forgotPasswordReqSchema } } } },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ token: z.string() }) } },
            description: "OTP generated and returned (admin context)",
        },
        204: { description: "OTP sent to user's email (user has email registered)" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description:
        "Request a password reset OTP. If the requester is authenticated (admin), the OTP is returned. If not authenticated and the user has an email, the OTP is emailed. If not authenticated and no email, returns 404.",
});

// # reset password

const resetPasswordReqSchema = z
    .object({ empId: z.string(), token: z.string().length(4), newPassword: z.string(), confirmPassword: z.string() })
    .refine(data => data.newPassword === data.confirmPassword, {
        message: "Passwords don't match",
        path: ["confirmPassword"],
    });

export const resetPasswordSpec = createRoute({
    method: "post",
    path: "/reset-password",
    tags: [APITags.Auth.name],
    request: { body: { content: { "application/json": { schema: resetPasswordReqSchema } } } },
    responses: {
        204: { description: "Password reset successful" },
        400: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Invalid or expired reset token",
        },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Validation failed (e.g. passwords do not match)",
        },
    },
    description: "Complete the password reset flow using an empId and 4-digit OTP",
});

// # set password (first-time login)

const setPasswordReqSchema = z
    .object({ newPassword: z.string(), confirmPassword: z.string() })
    .refine(data => data.newPassword === data.confirmPassword, {
        message: "Passwords don't match",
        path: ["confirmPassword"],
    });

export const setPasswordSpec = createRoute({
    method: "post",
    path: "/set-password",
    tags: [APITags.Auth.name],
    request: { body: { content: { "application/json": { schema: setPasswordReqSchema } } } },
    responses: {
        204: { description: "Password set successfully" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Validation failed (e.g. passwords do not match)",
        },
    },
    description:
        "Set a new password on first login (replaces the temporary <EMPID>@IE password). Requires authentication.",
});

// # token

export const tokenSpec = createRoute({
    method: "get",
    path: "/token",
    tags: [APITags.Auth.name],
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ token: z.string() }) } },
            description:
                "A short-lived JWT for the authenticated user, readable by JavaScript. Issued so a " +
                "SEPARATE service can verify the caller's identity: the `auth` cookie is HttpOnly and " +
                "scoped to this host, so it can neither be read by a browser client nor reach another " +
                "backend. Expires in 9 hours, independently of the 7-day session cookie.",
        },
        401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    },
    description:
        "Exchange the HttpOnly session cookie for a short-lived bearer token. Requires authentication. " +
        "The token is a fresh signing, not a copy of the cookie, so its lifetime is deliberately much " +
        "shorter than the session's.",
});

export const authSpecs = {
    prefix: "/auth",
    routes: [registerSpec, loginSpec, logoutSpec, tokenSpec, forgotPasswordSpec, resetPasswordSpec, setPasswordSpec],
} as const satisfies SpecGroup;
