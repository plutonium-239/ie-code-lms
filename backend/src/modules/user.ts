import {
    emailAvailabilitySpec,
    empIdAvailabilitySpec,
    getMeSpec,
    getUsersByProcessSpec,
    updateUserSpec,
} from "@lms/shared/spec/user.spec";
import { and, eq, ilike, inArray, or } from "drizzle-orm";

import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { processes, users } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";
import { promoteObject } from "../utils/s3.ts";

export const userAPI = new SafeOpenAPIHono();

// ── Get Users By Process ────────────────────────────────

const getUsersByProcessHandler: SafeRouteHandler<typeof getUsersByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const upConditions = and(
        eq(userProcesses.processId, process_id),
        query.batch_id ? eq(userProcesses.batchId, query.batch_id) : undefined,
        query.role ? eq(userProcesses.role, query.role) : undefined,
    );
    const enrollmentRows = await db
        .select({ userId: userProcesses.userId, role: userProcesses.role })
        .from(userProcesses)
        .where(upConditions);

    if (enrollmentRows.length === 0) return c.json([], 200);

    const roleMap = new Map(enrollmentRows.map(e => [e.userId, e.role]));
    const userIds = Array.from(roleMap.keys());

    const userConditions = and(
        inArray(users.id, userIds),
        query.query
            ? or(
                  ilike(users.name, `%${query.query}%`),
                  ilike(users.email, `%${query.query}%`),
                  ilike(users.empId, `%${query.query}%`),
              )
            : undefined,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const result = await db.select().from(users).where(userConditions).limit(limit).offset(offset);

    return c.json(
        result.map(u => ({
            id: u.id,
            name: u.name,
            email: u.email,
            empId: u.empId,
            mobileNumber: u.mobileNumber ?? undefined,
            permissions: u.permissions ?? undefined,
            profilePicture: u.profilePicture ?? undefined,
            createdAt: u.createdAt.toISOString(),
            role: roleMap.get(u.id)!,
        })),
        200,
    );
};

userAPI.safeOpenapi(getUsersByProcessSpec, getUsersByProcessHandler);

// ── Get Me ──────────────────────────────────────────────

const getMeHandler: SafeRouteHandler<typeof getMeSpec> = async c => {
    const userId = c.get("userId");

    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return c.json({ message: "User not found" }, 404);

    return c.json(
        {
            id: user.id,
            name: user.name,
            email: user.email,
            empId: user.empId,
            mobileNumber: user.mobileNumber ?? undefined,
            permissions: user.permissions ?? undefined,
            profilePicture: user.profilePicture ?? undefined,
            createdAt: user.createdAt.toISOString(),
        },
        200,
    );
};

userAPI.safeOpenapi(getMeSpec, getMeHandler);

// ── Update User ─────────────────────────────────────────

const updateUserHandler: SafeRouteHandler<typeof updateUserSpec> = async c => {
    const userId = c.get("userId");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) return c.json({ message: "User not found" }, 404);

    const [updated] = await db.update(users).set(body).where(eq(users.id, userId)).returning();

    if (body.profilePicture) await promoteObject(body.profilePicture);

    return c.json(
        {
            id: updated.id,
            name: updated.name,
            email: updated.email,
            empId: updated.empId,
            mobileNumber: updated.mobileNumber ?? undefined,
            permissions: updated.permissions ?? undefined,
            profilePicture: updated.profilePicture ?? undefined,
            createdAt: updated.createdAt.toISOString(),
        },
        200,
    );
};

userAPI.safeOpenapi(updateUserSpec, updateUserHandler);

// ── Email Availability ──────────────────────────────────

const emailAvailabilityHandler: SafeRouteHandler<typeof emailAvailabilitySpec> = async c => {
    const { email } = c.req.valid("query");

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email.toLowerCase())).limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

userAPI.safeOpenapi(emailAvailabilitySpec, emailAvailabilityHandler);

// ── EmpId Availability ──────────────────────────────────

const empIdAvailabilityHandler: SafeRouteHandler<typeof empIdAvailabilitySpec> = async c => {
    const { empId } = c.req.valid("query");

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.empId, empId)).limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

userAPI.safeOpenapi(empIdAvailabilitySpec, empIdAvailabilityHandler);
