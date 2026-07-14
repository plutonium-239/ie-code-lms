import {
    bulkChangeSessionStatusSpec,
    GeneratedSessionSchema,
    generateSessionSpec,
    getAllSessionsSpec,
} from "@lms/shared/spec/generated-session.spec";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../db/client.ts";
import { generatedQuestionSessions, questionOptions, questions } from "../db/schema/content_questions.ts";
import { processes } from "../db/schema/users_processes.ts";
import { generateQuestions } from "../utils/ai.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";

export const generatedSessionAPI = new SafeOpenAPIHono();

const DIFFICULTY_MAP: Record<string, "Beginner" | "Intermediate" | "Advanced"> = {
    easy: "Beginner",
    medium: "Intermediate",
    hard: "Advanced",
};

function mapSession(session: typeof generatedQuestionSessions.$inferSelect): z.infer<typeof GeneratedSessionSchema> {
    return {
        ...session,
        title: session.title ?? null,
        tags: session.tags ?? [],
        contentIds: session.contentIds ?? [],
        questions: session.questions ?? [],
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
    };
}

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

    try {
        const aiResponse = await generateQuestions({
            process_id,
            tags: body.tags,
            content_ids: body.contentIds,
            num_easy: body.numEasy,
            num_medium: body.numMedium,
            num_hard: body.numHard,
        });

        const createdQuestionIds: string[] = [];
        for (const q of aiResponse.questions) {
            const difficulty = DIFFICULTY_MAP[q.difficulty.toLowerCase()] ?? "Intermediate";
            const questionType = q.question_type === "Subjective" ? "Subjective" : "Objective";

            const [questionRow] = await db
                .insert(questions)
                .values({
                    text: q.question,
                    type: questionType,
                    processId: process_id,
                    difficulty,
                    generatedSessionId: session.id,
                    status: "Draft",
                    createdBy: c.get("userId"),
                    updatedBy: c.get("userId"),
                    correctAnswerNote: q.correct_answer_note,
                })
                .returning();

            if (q.options && q.options.length > 0) {
                await db
                    .insert(questionOptions)
                    .values(
                        q.options.map((opt, i) => ({
                            questionId: questionRow.id,
                            text: opt.option,
                            isCorrect: opt.is_correct,
                            sortOrder: i,
                        })),
                    );
            }

            createdQuestionIds.push(questionRow.id);
        }

        const [updated] = await db
            .update(generatedQuestionSessions)
            .set({ questions: createdQuestionIds })
            .where(eq(generatedQuestionSessions.id, session.id))
            .returning();

        return c.json(mapSession(updated), 201);
    } catch (err) {
        console.error("[AI] question generation failed:", err);
        return c.json(mapSession(session), 201);
    }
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

    return c.json(sessions.map(mapSession), 200);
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

    return c.json(mapSession(session), 200);
};

generatedSessionAPI.safeOpenapi(bulkChangeSessionStatusSpec, bulkChangeSessionStatusHandler);
