import { forgotPasswordSpec, loginSpec, registerSpec, resetPasswordSpec } from "@lms/shared/spec/auth.spec";
import bcrypt from "bcryptjs";
import { eq, and, gt, or, sql } from "drizzle-orm";
import { SignJWT } from "jose";

import env from "../config/env.ts";
import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { users } from "../db/schema/users_processes.ts";
import { requireAuth } from "../middlewares/auth.ts";
import { sendMail, sendRegistrationMail } from "../utils/email.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

const JWT_SECRET = new TextEncoder().encode(env.JWT_SECRET_KEY);

export const authAPI = new SafeOpenAPIHono();

// # ── Register ──────────────────────────────────────────

const registerHandler: SafeRouteHandler<typeof registerSpec> = async c => {
    const body = c.req.valid("json");
    const normalizedEmail = body.email.toLowerCase();

    const existing = await db
        .select()
        .from(users)
        .where(or(eq(users.email, normalizedEmail), eq(users.empId, body.empId)))
        .limit(1);

    if (existing.length > 0) {
        return c.json({ message: "User with this email or Employee ID already exists" }, 409);
    }

    const providedPassword = body.password ?? crypto.randomUUID().slice(0, 12);
    const hashedPassword = await bcrypt.hash(providedPassword, 12);
    const isTempPasswordUpdated = !!body.password;

    const [newUser] = await db
        .insert(users)
        .values({
            name: body.name,
            email: normalizedEmail,
            empId: body.empId,
            mobileNumber: body.mobileNumber,
            permissions: body.permissions,
            password: hashedPassword,
            isTempPasswordUpdated,
            createdBy: c.get("userId"),
        })
        .returning();

    if (newUser) {
        await sendRegistrationMail(newUser.email, newUser.name, providedPassword);
    }

    return c.body(null, 201);
};

authAPI.use("/register", requireAuth);
authAPI.safeOpenapi(registerSpec, registerHandler);

// # ── Login ─────────────────────────────────────────────

const loginHandler: SafeRouteHandler<typeof loginSpec> = async c => {
    const body = c.req.valid("json");
    const normalizedEmail = body.email.toLowerCase();

    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

    if (!user || !(await bcrypt.compare(body.password, user.password))) {
        return c.json({ message: "Invalid email or password" }, 401);
    }

    const enrollments = await db
        .select({ processId: userProcesses.processId, role: userProcesses.role })
        .from(userProcesses)
        .where(eq(userProcesses.userId, user.id));

    const roles: Record<string, string> = {};
    for (const e of enrollments) {
        roles[e.processId] = e.role;
    }

    const token = await new SignJWT({ sub: user.id, roles })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(env.JWT_EXPIRY)
        .sign(JWT_SECRET);

    return c.json({ token }, 200);
};

authAPI.safeOpenapi(loginSpec, loginHandler);

// # ── Forgot Password ───────────────────────────────────

const forgotPasswordHandler: SafeRouteHandler<typeof forgotPasswordSpec> = async c => {
    const body = c.req.valid("json");
    const normalizedEmail = body.email.toLowerCase();

    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

    if (user) {
        const token = crypto.randomUUID();
        const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();

        await db
            .update(users)
            .set({ passwordResetToken: token, passwordResetTokenExpiry: expiry })
            .where(eq(users.id, user.id));

        try {
            await sendMail(
                user.email,
                "Password Reset",
                `<p>Your password reset token is: <strong>${token}</strong></p>`,
            );
        } catch (err) {
            console.error("[EMAIL] Failed to send password reset email:", err);
        }
    }

    return c.body(null, 204);
};

authAPI.safeOpenapi(forgotPasswordSpec, forgotPasswordHandler);

// # ── Reset Password ────────────────────────────────────

const resetPasswordHandler: SafeRouteHandler<typeof resetPasswordSpec> = async c => {
    const body = c.req.valid("json");

    const [user] = await db
        .select()
        .from(users)
        .where(and(eq(users.passwordResetToken, body.token), gt(users.passwordResetTokenExpiry, sql`NOW()`)))
        .limit(1);

    if (!user) {
        return c.json({ message: "Invalid or expired reset token" }, 400);
    }

    const hashedPassword = await bcrypt.hash(body.newPassword, 12);

    await db
        .update(users)
        .set({
            password: hashedPassword,
            isTempPasswordUpdated: true,
            passwordResetToken: null,
            passwordResetTokenExpiry: null,
        })
        .where(eq(users.id, user.id));

    return c.body(null, 204);
};

authAPI.safeOpenapi(resetPasswordSpec, resetPasswordHandler);
