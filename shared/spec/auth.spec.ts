import { createRoute } from "@hono/zod-openapi";
import { z } from "zod";

import { ErrorSchema } from "./common";
import { UserSchema } from "./user.spec";

// # register

const registerReqSchema = UserSchema.pick({
    name: true,
    email: true,
    empId: true,
    role: true,
    mobileNumber: true,
    permissions: true,
}).extend({ processIds: z.array(z.uuid()).optional(), password: z.string().optional() });

export const registerSpec = createRoute({
    method: "post",
    path: "/register",
    request: { body: { content: { "application/json": { schema: registerReqSchema } } } },
    responses: {
        201: { description: "A new user is registered succcesfully" }, // no body
        409: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "A user with this email or Employee ID already exists",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Register a new user",
});

// # login

const loginReqSchema = z.object({ email: z.email(), password: z.string() });

export const loginSpec = createRoute({
    method: "post",
    path: "/login",
    request: { body: { content: { "application/json": { schema: loginReqSchema } } } },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ token: z.string() }) } },
            description: "Login successful",
        },
        401: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid email or password" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Authenticate a user and receive a JWT",
});

// # forgot password

const forgotPasswordReqSchema = z.object({ email: z.email() });

export const forgotPasswordSpec = createRoute({
    method: "post",
    path: "/forgot-password",
    request: { body: { content: { "application/json": { schema: forgotPasswordReqSchema } } } },
    responses: {
        204: { description: "Password reset link sent (always returns success to prevent enumeration)" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Request a password reset email",
});

// # reset password

const resetPasswordReqSchema = z
    .object({ token: z.uuid(), newPassword: z.string(), confirmPassword: z.string() })
    .refine(data => data.newPassword === data.confirmPassword, {
        message: "Passwords don't match",
        path: ["confirmPassword"],
    });

export const resetPasswordSpec = createRoute({
    method: "post",
    path: "/reset-password",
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
    description: "Complete the forgot password flow using a magic link token",
});
