import { and, eq } from "drizzle-orm";

import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";


export async function isTrainerOrAdmin(userId: string, processId: string): Promise<boolean> {
    const [up] = await db
        .select({ role: userProcesses.role })
        .from(userProcesses)
        .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, processId)))
        .limit(1);
    return up?.role === "Admin" || up?.role === "Trainer";
}