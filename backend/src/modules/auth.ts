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
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

const JWT_SECRET = new TextEncoder().encode(env.JWT_SECRET_KEY);
const TRAININGSIM_JWT_SECRET = new TextEncoder().encode(env.TRAININGSIM_JWT_SECRET_KEY);

export const authAPI = new SafeOpenAPIHono();

// # Register

const registerHandler: SafeRouteHandler<typeof registerSpec> = async c => {
    const body = c.req.valid("json");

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

    // Two queries, run together so this costs one round trip rather than two.
    const [enrollments, [user]] = await Promise.all([
        db
            .select({ processId: userProcesses.processId, role: userProcesses.role })
            .from(userProcesses)
            // isBlocked is EXCLUDED, and that is the point of this filter. Training-sim scopes
            // every request to one process by looking the process id up in this roles map, and it
            // cannot see is_blocked any other way: the token is its only authorization input and
            // it makes no call back to LMS. Without this, blocking someone from a process still
            // leaves them a working Trainer there in training-sim. LMS already honours the flag in
            // getProcessesByUserHandler, getProcessByIdHandler and analytics — this was the
            // outlier.
            .where(and(eq(userProcesses.userId, userId), eq(userProcesses.isBlocked, false))),
        db.select({ permissions: users.permissions }).from(users).where(eq(users.id, userId)).limit(1),
    ]);

    const roles: Record<string, (typeof userRoleValues)[number]> = {};
    for (const e of enrollments) {
        roles[e.processId] = e.role;
    }

    // Global permissions, orthogonal to the per-process role map: "All" is the superuser bypass
    // that LMS itself applies in asset.ts and course.ts. Training-sim needs it because such a user
    // holds no user_processes row at all and would otherwise see nothing there.
    //
    // Normalised to [] rather than left null or absent: a consumer must not have to tell three
    // states apart, and training-sim's decoder has to tolerate the absent case anyway for the ~9h
    // life of any token minted before this shipped.
    const permissions = user?.permissions ?? [];

    const token = await new SignJWT({ sub: userId, roles, permissions })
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
    const body = c.req.valid("json");

    const [user] = await db.select().from(users).where(eq(users.empId, body.empId)).limit(1);

    if (!user) return c.json({ message: "User not found" }, 404);

    const otp = String(Math.floor(1000 + Math.random() * 9000));
    const expiry = new Date(Date.now() + 10 * 60 * 1000);

    await db
        .update(users)
        .set({ passwordResetToken: otp, passwordResetTokenExpiry: expiry })
        .where(eq(users.id, user.id));

    const isAuthed = c.get("userId") !== undefined;

    if (isAuthed) {
        return c.json({ token: otp }, 200);
    }

    if (user.email) {
        try {
            await sendMail(user.email, "Password Reset", `<p>Your password reset OTP is: <strong>${otp}</strong></p>`);
        } catch (err) {
            console.error("[EMAIL] Failed to send password reset email:", err);
            // request still returns 204, so the 5xx flush never runs for it
            captureException(err);
            void flush(2000);
        }
        return c.body(null, 204);
    }

    return c.json({ message: "User not found" }, 404);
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
