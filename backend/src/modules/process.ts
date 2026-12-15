import type { ProcessSchema } from "@lms/shared/spec/process.spec";
import {
    createBatchInProcessSpec,
    blockUserSpec,
    createProcessSpec,
    directEnrollSpec,
    getAllProcessesSpec,
    getBatchesByProcessSpec,
    getProcessByIdSpec,
    getProcessStatsSpec,
    getProcessesByUserSpec,
    updateProcessSpec,
    addUsersToProcessSpec,
} from "@lms/shared/spec/process.spec";
import { eq, and, count, inArray } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { contents } from "../db/schema/content_questions.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { assignments, courses, tasks } from "../db/schema/tasks_assignments_courses.ts";
import { processes, batches, users } from "../db/schema/users_processes.ts";
import { isAdminAnywhere, isProcessAdmin, isSuperAdmin, isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { promoteObject } from "../utils/s3.ts";

export const processAPI = new SafeOpenAPIHono();

// # Helpers

function generateCode(name: string): string {
    const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    const suffix = Math.random().toString(36).substring(2, 6);
    const code = `${slug}-${suffix}`;
    return code.length > 50 ? code.slice(0, 50) : code;
}

const assertProcess = async (id: string) => {
    const [p] = await db.select().from(processes).where(eq(processes.id, id)).limit(1);
    if (!p) return null;
    return p;
};

function mapProcess(process_: typeof processes.$inferSelect): z.infer<typeof ProcessSchema> {
    return { ...process_, createdAt: process_.createdAt.toISOString(), updatedAt: process_.updatedAt.toISOString() };
}

// # Create Process

const createProcessHandler: SafeRouteHandler<typeof createProcessSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isSuperAdmin(c.get("userId")))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    let code: string;
    for (;;) {
        code = generateCode(body.name);
        const existing = await db.select().from(processes).where(eq(processes.code, code)).limit(1);
        if (existing.length === 0) break;
    }

    const [process] = await db
        .insert(processes)
        .values({
            name: body.name,
            description: body.description,
            metaDescription: body.metaDescription,
            lineOfBusiness: body.lineOfBusiness,
            maxTrainees: body.maxTrainees,
            profilePicture: body.profilePicture,
            bannerImage: body.bannerImage,
            code,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        })
        .returning();

    if (body.profilePicture) await promoteObject(body.profilePicture);
    if (body.bannerImage) await promoteObject(body.bannerImage);

    return c.json(mapProcess(process), 201);
};

processAPI.safeOpenapi(createProcessSpec, createProcessHandler);

// # Update Process

const updateProcessHandler: SafeRouteHandler<typeof updateProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process not found" }, 404);

    if (!(await isProcessAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [updated] = await db
        .update(processes)
        .set({ ...body, updatedBy: c.get("userId") })
        .where(eq(processes.id, process_id))
        .returning();

    if (body.profilePicture) await promoteObject(body.profilePicture);
    if (body.bannerImage) await promoteObject(body.bannerImage);

    return c.json(mapProcess(updated), 200);
};

processAPI.safeOpenapi(updateProcessSpec, updateProcessHandler);

// # Get All Processes

const getAllProcessesHandler: SafeRouteHandler<typeof getAllProcessesSpec> = async c => {
    if (!(await isSuperAdmin(c.get("userId")))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const all = await db.select().from(processes);
    return c.json(all.map(mapProcess), 200);
};

processAPI.safeOpenapi(getAllProcessesSpec, getAllProcessesHandler);

// # Get Processes By User

const getProcessesByUserHandler: SafeRouteHandler<typeof getProcessesByUserSpec> = async c => {
    const { user_id } = c.req.valid("param");

    const [user] = await db.select().from(users).where(eq(users.id, user_id)).limit(1);
    if (!user) return c.json({ message: "User not found" }, 404);

    // Users may list their own processes; anyone managing users may list anyone's.
    const callerId = c.get("userId");
    if (user_id !== callerId && !(await isAdminAnywhere(callerId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const userProcs = await db
        .select({ processId: userProcesses.processId })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, user_id), eq(userProcesses.isBlocked, false)));

    if (userProcs.length === 0) return c.json([], 200);

    const procIds = userProcs.map(up => up.processId);
    const result = await db.select().from(processes).where(inArray(processes.id, procIds));

    return c.json(result.map(mapProcess), 200);
};

processAPI.safeOpenapi(getProcessesByUserSpec, getProcessesByUserHandler);

// # Get Process By ID

const getProcessByIdHandler: SafeRouteHandler<typeof getProcessByIdSpec> = async c => {
    const { process_id } = c.req.valid("param");

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process not found" }, 404);

    // Any process member may read the process; outsiders get a 404 so ids don't leak existence.
    const userId = c.get("userId");
    const userProcess = await db
        .select()
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, process_id)));
    if (userProcess.length === 0) return c.json({ message: "Process not found" }, 404);
    if (userProcess[0].isBlocked) return c.json({ message: "Process not found" }, 404);

    return c.json(mapProcess(process), 200);
};

processAPI.safeOpenapi(getProcessByIdSpec, getProcessByIdHandler);

// # Create Batch in Process

const createBatchHandler: SafeRouteHandler<typeof createBatchInProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process not found" }, 404);

    await db
        .insert(batches)
        .values({
            name: body.name,
            processId: process_id,
            startDate: body.startDate ?? null,
            status: "Active",
            createdBy: c.get("userId"),
        });

    return c.body(null, 201);
};

processAPI.safeOpenapi(createBatchInProcessSpec, createBatchHandler);

// # Get Batches By Process

const getBatchesHandler: SafeRouteHandler<typeof getBatchesByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process not found" }, 404);

    // Left join userProcesses to count enrolled users per batch; batches with no users yield 0
    const result = await db
        .select({
            id: batches.id,
            name: batches.name,
            processId: batches.processId,
            startDate: batches.startDate,
            createdAt: batches.createdAt,
            userCount: count(userProcesses.userId),
        })
        .from(batches)
        .leftJoin(userProcesses, eq(userProcesses.batchId, batches.id))
        .where(eq(batches.processId, process_id))
        .groupBy(batches.id);

    return c.json(
        result.map(b => ({
            id: b.id,
            name: b.name,
            processId: b.processId,
            startDate: b.startDate,
            userCount: b.userCount,
            createdAt: b.createdAt.toISOString(),
        })),
        200,
    );
};

processAPI.safeOpenapi(getBatchesByProcessSpec, getBatchesHandler);

// # Add Users to Batch

const addUsersToBatchHandler: SafeRouteHandler<typeof addUsersToProcessSpec> = async c => {
    const { batch_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [batch] = await db.select().from(batches).where(eq(batches.id, batch_id)).limit(1);
    if (!batch) return c.json({ message: "Batch or Users not found" }, 404);

    // Only Admins may enroll users with a role (role-minting).
    if (!(await isProcessAdmin(c.get("userId"), batch.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const userIds = body.enrollments.map(e => e.userId);
    const existingUsers = await db
        .select({ id: users.id, isSuperAdmin: users.isSuperAdmin })
        .from(users)
        .where(inArray(users.id, userIds));

    if (existingUsers.length !== userIds.length) {
        return c.json({ message: "Batch or Users not found" }, 404);
    }

    const superAdminIds = new Set(existingUsers.filter(u => u.isSuperAdmin).map(u => u.id));
    if (body.enrollments.some(e => superAdminIds.has(e.userId) && e.role !== "Admin")) {
        return c.json({ message: "Super admins can only be enrolled as Admin" }, 422);
    }

    await db
        .insert(userProcesses)
        .values(
            body.enrollments.map(e => ({
                userId: e.userId,
                processId: batch.processId,
                batchId: batch_id,
                role: e.role,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        );

    return c.body(null, 201);
};

processAPI.safeOpenapi(addUsersToProcessSpec, addUsersToBatchHandler);

// # Enroll Users Directly into Process

const directEnrollHandler: SafeRouteHandler<typeof directEnrollSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process or Users not found" }, 404);

    // Only Admins may enroll users with a role (role-minting).
    if (!(await isProcessAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const userIds = body.enrollments.map(e => e.userId);
    const existingUsers = await db
        .select({ id: users.id, isSuperAdmin: users.isSuperAdmin })
        .from(users)
        .where(inArray(users.id, userIds));

    if (existingUsers.length !== userIds.length) {
        return c.json({ message: "Process or Users not found" }, 404);
    }

    const superAdminIds = new Set(existingUsers.filter(u => u.isSuperAdmin).map(u => u.id));
    if (body.enrollments.some(e => superAdminIds.has(e.userId) && e.role !== "Admin")) {
        return c.json({ message: "Super admins can only be enrolled as Admin" }, 422);
    }

    await db
        .insert(userProcesses)
        .values(
            body.enrollments.map(e => ({
                userId: e.userId,
                processId: process_id,
                role: e.role,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        );

    return c.body(null, 201);
};

processAPI.safeOpenapi(directEnrollSpec, directEnrollHandler);

// # Get Process Stats

const getProcessStatsHandler: SafeRouteHandler<typeof getProcessStatsSpec> = async c => {
    const { process_id } = c.req.valid("param");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const process = await assertProcess(process_id);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [[contentRow], [taskRow], [courseRow], [assignmentRow]] = await Promise.all([
        db.select({ count: count() }).from(contents).where(eq(contents.processId, process_id)),
        db.select({ count: count() }).from(tasks).where(eq(tasks.processId, process_id)),
        db.select({ count: count() }).from(courses).where(eq(courses.processId, process_id)),
        db.select({ count: count() }).from(assignments).where(eq(assignments.processId, process_id)),
    ]);

    return c.json(
        {
            contentCount: contentRow.count,
            taskCount: taskRow.count,
            courseCount: courseRow.count,
            assignmentCount: assignmentRow.count,
        },
        200,
    );
};

processAPI.safeOpenapi(getProcessStatsSpec, getProcessStatsHandler);

// # Block / Unblock User

const blockUserHandler: SafeRouteHandler<typeof blockUserSpec> = async c => {
    const { process_id, user_id } = c.req.valid("param");
    const { action } = c.req.valid("json");

    // User management is an admin duty.
    if (!(await isProcessAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [link] = await db
        .select()
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, user_id), eq(userProcesses.processId, process_id)))
        .limit(1);

    if (!link) return c.json({ message: "Process or User not found" }, 404);

    await db
        .update(userProcesses)
        .set({ isBlocked: action === "block", updatedBy: c.get("userId") })
        .where(and(eq(userProcesses.userId, user_id), eq(userProcesses.processId, process_id)));

    return c.body(null, 204);
};

processAPI.safeOpenapi(blockUserSpec, blockUserHandler);
