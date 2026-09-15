import { and, eq } from "drizzle-orm";

import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { users } from "../db/schema/users_processes.ts";

export async function isTrainerOrAdmin(userId: string, processId: string): Promise<boolean> {
    const [up] = await db
        .select({ role: userProcesses.role })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, processId)))
        .limit(1);
    return up?.role === "Admin" || up?.role === "Trainer";
}

export async function isProcessAdmin(userId: string, processId: string): Promise<boolean> {
    const [up] = await db
        .select({ role: userProcesses.role })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, processId)))
        .limit(1);
    return up?.role === "Admin";
}

export async function isSuperAdmin(userId: string): Promise<boolean> {
    const [user] = await db
        .select({ isSuperAdmin: users.isSuperAdmin })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
    return user?.isSuperAdmin ?? false;
}

// Global user-management actions (register, lookups) are open to Admins of any process.
export async function isAdminAnywhere(userId: string): Promise<boolean> {
    const rows = await db
        .select({ processId: userProcesses.processId })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.role, "Admin")))
        .limit(1);
    return rows.length > 0 || (await isSuperAdmin(userId));
}

export async function isEnrolledInProcess(userId: string, processId: string): Promise<boolean> {
    const rows = await db
        .select({ processId: userProcesses.processId })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, processId)))
        .limit(1);
    return rows.length > 0;
}
