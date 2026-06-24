import {
    bulkChangeSessionStatusSpec,
    generateSessionSpec,
    getAllSessionsSpec,
} from "@lms/shared/spec/generated-session.spec";
import { eq } from "drizzle-orm";

import { db } from "../db/client.ts";
import { generatedQuestionSessions, questions } from "../db/schema/content_questions.ts";
import { processes } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

export const generatedSessionAPI = new SafeOpenAPIHono();

// ── Generate Session ────────────────────────────────────

const generateSessionHandler: SafeRouteHandler<typeof generateSessionSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [session] = await db
        .insert(generatedQuestionSessions)
        .values({
            processId: process_id,
            title: body.title,
            numEasy: body.numEasy,
            numMedium: body.numMedium,
            numHard: body.numHard,
            tags: body.tags,
            contentIds: body.contentIds,
            questions: [],
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        })
        .returning();

    return c.json(
        {
            ...session,
            title: session.title ?? null,
            tags: session.tags ?? [],
            contentIds: session.contentIds ?? [],
            questions: session.questions ?? [],
        },
        201,
    );
};

generatedSessionAPI.safeOpenapi(generateSessionSpec, generateSessionHandler);

// ── Get All Sessions ────────────────────────────────────

const getAllSessionsHandler: SafeRouteHandler<typeof getAllSessionsSpec> = async c => {
    const { process_id } = c.req.valid("param");

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const sessions = await db
        .select()
        .from(generatedQuestionSessions)
        .where(eq(generatedQuestionSessions.processId, process_id));

    return c.json(
        sessions.map(s => ({
            ...s,
            title: s.title ?? null,
            tags: s.tags ?? [],
            contentIds: s.contentIds ?? [],
            questions: s.questions ?? [],
        })),
        200,
    );
};

generatedSessionAPI.safeOpenapi(getAllSessionsSpec, getAllSessionsHandler);

// ── Bulk Change Session Status ──────────────────────────

const bulkChangeSessionStatusHandler: SafeRouteHandler<typeof bulkChangeSessionStatusSpec> = async c => {
    const { session_id } = c.req.valid("param");
    const { newStatus } = c.req.valid("json");

    const [session] = await db
        .select()
        .from(generatedQuestionSessions)
        .where(eq(generatedQuestionSessions.id, session_id))
        .limit(1);
    if (!session) return c.json({ message: "Session not found" }, 404);

    await db
        .update(questions)
        .set({ status: newStatus, updatedBy: c.get("userId") })
        .where(eq(questions.generatedSessionId, session_id));

    return c.json(
        {
            ...session,
            title: session.title ?? null,
            tags: session.tags ?? [],
            contentIds: session.contentIds ?? [],
            questions: session.questions ?? [],
        },
        200,
    );
};

generatedSessionAPI.safeOpenapi(bulkChangeSessionStatusSpec, bulkChangeSessionStatusHandler);
