import { getSignedCookies } from "@aws-sdk/cloudfront-signer";
import type { userRoleValues } from "@lms/shared/enums.ts";
import {
    forgotPasswordSpec,
    loginSpec,
    logoutSpec,
    registerSpec,
    resetPasswordSpec,
    setPasswordSpec,
    tokenSpec,
} from "@lms/shared/spec/auth.spec";
import { captureException, flush } from "@sentry/bun";
import bcrypt from "bcryptjs";
import { and, eq, gt, sql } from "drizzle-orm";
import { deleteCookie, setCookie } from "hono/cookie";
import { SignJWT } from "jose";

import env from "../config/env.ts";
import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { users } from "../db/schema/users_processes.ts";
import { requireAuth } from "../middlewares/auth.ts";
import { sendMail, sendRegistrationMail } from "../utils/email.ts";
import { isAdminAnywhere, isProcessAdmin, isSuperAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

const JWT_SECRET = new TextEncoder().encode(env.JWT_SECRET_KEY);
const TRAININGSIM_JWT_SECRET = new TextEncoder().encode(env.TRAININGSIM_JWT_SECRET_KEY);

export const authAPI = new SafeOpenAPIHono();

// # Register

const registerHandler: SafeRouteHandler<typeof registerSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isAdminAnywhere(c.get("userId")))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const existing = await db.select().from(users).where(eq(users.empId, body.empId)).limit(1);

    if (existing.length > 0) {
        return c.json({ message: "User with this Employee ID already exists" }, 409);
    }

    const tempPassword = body.empId.toUpperCase() + "@IE";
    const hashedPassword = await bcrypt.hash(tempPassword, 12);

    const [newUser] = await db
        .insert(users)
        .values({
            name: body.name,
            email: body.email ?? null,
            empId: body.empId,
            mobileNumber: body.mobileNumber,
            password: hashedPassword,
            isTempPasswordUpdated: false,
            createdBy: c.get("userId"),
        })
        .returning();

    if (newUser.email) {
        await sendRegistrationMail(newUser.email, newUser.name, tempPassword);
    }

    return c.json({ id: newUser.id }, 201);
};

authAPI.use("/register", requireAuth);
authAPI.safeOpenapi(registerSpec, registerHandler);

// # Login

const loginHandler: SafeRouteHandler<typeof loginSpec> = async c => {
    const body = c.req.valid("json");

    const [user] = await db.select().from(users).where(eq(users.empId, body.empId)).limit(1);

    if (!user || !(await bcrypt.compare(body.password, user.password))) {
        return c.json({ message: "Invalid employee ID or password" }, 401);
    }

    const enrollments = await db
        .select({ processId: userProcesses.processId, role: userProcesses.role })
        .from(userProcesses)
        .where(eq(userProcesses.userId, user.id));

    const roles: Record<string, (typeof userRoleValues)[number]> = {};
    for (const e of enrollments) {
        roles[e.processId] = e.role;
    }

    const token = await new SignJWT({ sub: user.id })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(env.JWT_EXPIRY)
        .sign(JWT_SECRET);

    setCookie(c, "auth", token, {
        httpOnly: true,
        secure: true,
        sameSite: "None",
        path: "/api",
        maxAge: 60 * 60 * 24 * 7,
    });

    const policy = {
        Statement: [
            {
                Resource: `${env.CLOUDFRONT_BASE_URL}/*`,
                Condition: { DateLessThan: { "AWS:EpochTime": Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 } },
            },
        ],
    };

    const cookies = getSignedCookies({
        keyPairId: env.AWS_CF_KEY_PAIR_ID,
        // atob works here because PEM keys have all bytes < 128, so the binary string returned by atob === utf-8
        privateKey: atob(env.AWS_CF_PRIVATE_KEY),
        policy: JSON.stringify(policy),
    });

    setCookie(c, "CloudFront-Key-Pair-Id", cookies["CloudFront-Key-Pair-Id"], {
        httpOnly: true,
        secure: true,
        path: "/media",
    });
    setCookie(c, "CloudFront-Signature", cookies["CloudFront-Signature"], {
        httpOnly: true,
        secure: true,
        path: "/media",
    });
    setCookie(c, "CloudFront-Policy", cookies["CloudFront-Policy"]!, { httpOnly: true, secure: true, path: "/media" });

    return c.json({ roles, isTempPassword: !user.isTempPasswordUpdated }, 200);
};

authAPI.safeOpenapi(loginSpec, loginHandler);

// # Logout

const logoutHandler: SafeRouteHandler<typeof logoutSpec> = async c => {
    deleteCookie(c, "auth", { path: "/api" });
    deleteCookie(c, "CloudFront-Key-Pair-Id", { path: "/media" });
    deleteCookie(c, "CloudFront-Signature", { path: "/media" });
    deleteCookie(c, "CloudFront-Policy", { path: "/media" });
    return c.body(null, 204);
};

authAPI.safeOpenapi(logoutSpec, logoutHandler);

// # Token

const tokenHandler: SafeRouteHandler<typeof tokenSpec> = async c => {
    const userId = c.get("userId");

    const [enrollments, userIsSuperAdmin] = await Promise.all([
        db
            .select({ processId: userProcesses.processId, role: userProcesses.role })
            .from(userProcesses)
            .where(and(eq(userProcesses.userId, userId), eq(userProcesses.isBlocked, false))),
        isSuperAdmin(userId),
    ]);

    const roles: Record<string, (typeof userRoleValues)[number]> = {};
    for (const e of enrollments) {
        roles[e.processId] = e.role;
    }

    const token = await new SignJWT({ sub: userId, roles, isSuperAdmin: userIsSuperAdmin })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(env.TRAININGSIM_JWT_EXPIRY)
        .sign(TRAININGSIM_JWT_SECRET);

    return c.json({ token }, 200);
};

authAPI.use("/token", requireAuth);
authAPI.safeOpenapi(tokenSpec, tokenHandler);

// # Forgot Password

const forgotPasswordHandler: SafeRouteHandler<typeof forgotPasswordSpec> = async c => {
    const { empId, processId } = c.req.valid("json");
    const callerId = c.get("userId");

    const [user] = await db.select().from(users).where(eq(users.empId, empId)).limit(1);
    if (!user) return c.json({ message: "User not found" }, 404);

    const generateOtp = async () => {
        const otp = String(Math.floor(1000 + Math.random() * 9000));
        const expiry = new Date(Date.now() + 10 * 60 * 1000);
        await db
            .update(users)
            .set({ passwordResetToken: otp, passwordResetTokenExpiry: expiry })
            .where(eq(users.id, user.id));
        return otp;
    };

    // Admin path: Admin of the given process may fetch the OTP for any user enrolled in it.
    if (callerId && processId && (await isProcessAdmin(callerId, processId))) {
        const [enrollment] = await db
            .select({ userId: userProcesses.userId })
            .from(userProcesses)
            .where(and(eq(userProcesses.userId, user.id), eq(userProcesses.processId, processId)))
            .limit(1);
        if (enrollment) return c.json({ token: await generateOtp() }, 200);
    }

    // Self-service path: authenticated callers may only request an OTP for their own account.
    if (callerId && user.id !== callerId) return c.json({ message: "Not authorized" }, 403);

    // The OTP is delivered via the registered email; accounts without one cannot self-serve.
    if (!user.email) return c.json({ message: "User not found" }, 404);

    const otp = await generateOtp();
    try {
        await sendMail(user.email, "Password Reset", `<p>Your password reset OTP is: <strong>${otp}</strong></p>`);
    } catch (err) {
        console.error("[EMAIL] Failed to send password reset email:", err);
        // request still returns 204, so the 5xx flush never runs for it
        captureException(err);
        void flush(2000);
    }
    return c.body(null, 204);
};

authAPI.safeOpenapi(forgotPasswordSpec, forgotPasswordHandler);

// # Reset Password

const resetPasswordHandler: SafeRouteHandler<typeof resetPasswordSpec> = async c => {
    const body = c.req.valid("json");

    const [user] = await db
        .select()
        .from(users)
        .where(
            and(
                eq(users.empId, body.empId),
                eq(users.passwordResetToken, body.token),
                gt(users.passwordResetTokenExpiry, sql`NOW()`),
            ),
        )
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

// # Set Password (first-time login)

const setPasswordHandler: SafeRouteHandler<typeof setPasswordSpec> = async c => {
    const body = c.req.valid("json");
    const userId = c.get("userId");

    const hashedPassword = await bcrypt.hash(body.newPassword, 12);

    await db.update(users).set({ password: hashedPassword, isTempPasswordUpdated: true }).where(eq(users.id, userId));

    return c.body(null, 204);
};

authAPI.use("/set-password", requireAuth);
authAPI.safeOpenapi(setPasswordSpec, setPasswordHandler);
