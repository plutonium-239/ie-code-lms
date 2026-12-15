import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
import {
    bulkChangeSessionStatusSpec,
    generateSessionSpec,
    getAllSessionsSpec,
} from "@lms/shared/spec/generated-session.spec";
import { captureException } from "@sentry/bun";
import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { generatedQuestionSessions, questionOptions, questions, tags } from "../db/schema/content_questions.ts";
import { questionTags } from "../db/schema/jointables.ts";
import { processes } from "../db/schema/users_processes.ts";
import { generateQuestions } from "../utils/ai.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { generateColorFromName } from "./tag.ts";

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

// # Generate Session

const generateSessionHandler: SafeRouteHandler<typeof generateSessionSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    let aiResponse;
    try {
        aiResponse = await generateQuestions({
            process_id,
            tags: body.tags,
            content_ids: body.contentIds,
            num_easy: body.numEasy,
            num_medium: body.numMedium,
            num_hard: body.numHard,
        });
    } catch (err) {
        console.error("[AI] question generation failed:", err);
        captureException(err);
        return c.json({ message: "AI service failed to generate questions" }, 502);
    }

    const updated = await db.transaction(async tx => {
        const [session] = await tx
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

        const questionValues: (typeof questions.$inferInsert)[] = aiResponse.questions.map(q => {
            const difficulty = DIFFICULTY_MAP[q.difficulty.toLowerCase()] ?? "Intermediate";
            const questionType = q.question_type === "Subjective" ? "Subjective" : "Objective";
            return {
                text: q.question,
                type: questionType,
                processId: process_id,
                difficulty,
                generatedSessionId: session.id,
                maxMarks: difficulty === "Beginner" ? 1 : difficulty === "Intermediate" ? 2 : 3,
                status: "Draft",
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
                correctAnswerNote: q.correct_answer_note,
            };
        });
        const questionRows = await tx.insert(questions).values(questionValues).returning();

        // `.returning()` preserves input order, so index `i` maps back to the AI question.
        const optionValues: (typeof questionOptions.$inferInsert)[] = questionRows.flatMap((row, i) => {
            const q = aiResponse.questions[i];
            return (q.options ?? []).map((opt, j) => ({
                questionId: row.id,
                text: opt.option,
                isCorrect: opt.is_correct,
                sortOrder: j,
            }));
        });
        if (optionValues.length > 0) {
            await tx.insert(questionOptions).values(optionValues);
        }

        // The AI service returns tag names, not IDs.
        // Resolve them against the process's existing tags and create any that don't exist yet.
        const allTagNames = Array.from(new Set(aiResponse.questions.flatMap(q => q.tags ?? [])));
        const tagIdByName = new Map<string, string>();
        if (allTagNames.length > 0) {
            const existingTags = await tx
                .select()
                .from(tags)
                .where(and(eq(tags.processId, process_id), inArray(tags.name, allTagNames)));
            for (const t of existingTags) tagIdByName.set(t.name, t.id);

            const namesToCreate = allTagNames.filter(n => !tagIdByName.has(n));
            if (namesToCreate.length > 0) {
                const createdTags = await tx
                    .insert(tags)
                    .values(
                        namesToCreate.map(name => ({
                            name,
                            processId: process_id,
                            color: generateColorFromName(name),
                            createdBy: c.get("userId"),
                            updatedBy: c.get("userId"),
                        })),
                    )
                    .returning();
                for (const t of createdTags) tagIdByName.set(t.name, t.id);
            }
        }

        const tagValues: (typeof questionTags.$inferInsert)[] = questionRows.flatMap((row, i) => {
            const q = aiResponse.questions[i];
            const seenTagNames = new Set<string>();
            return (q.tags ?? [])
                .filter(name => {
                    if (seenTagNames.has(name)) return false;
                    seenTagNames.add(name);
                    return true;
                })
                .map(name => ({ questionId: row.id, tagId: tagIdByName.get(name)! }));
        });
        if (tagValues.length > 0) {
            await tx.insert(questionTags).values(tagValues);
        }

        const [row] = await tx
            .update(generatedQuestionSessions)
            .set({ questions: questionRows.map(r => r.id) })
            .where(eq(generatedQuestionSessions.id, session.id))
            .returning();

        return row;
    });

    return c.json(mapSession(updated), 201);
};

generatedSessionAPI.safeOpenapi(generateSessionSpec, generateSessionHandler);

// # Get All Sessions

const getAllSessionsHandler: SafeRouteHandler<typeof getAllSessionsSpec> = async c => {
    const { process_id } = c.req.valid("param");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const sessions = await db
        .select()
        .from(generatedQuestionSessions)
        .where(eq(generatedQuestionSessions.processId, process_id));

    return c.json(sessions.map(mapSession), 200);
};

generatedSessionAPI.safeOpenapi(getAllSessionsSpec, getAllSessionsHandler);

// # Bulk Change Session Status

const bulkChangeSessionStatusHandler: SafeRouteHandler<typeof bulkChangeSessionStatusSpec> = async c => {
    const { session_id } = c.req.valid("param");
    const { newStatus } = c.req.valid("json");

    const [session] = await db
        .select()
        .from(generatedQuestionSessions)
        .where(eq(generatedQuestionSessions.id, session_id))
        .limit(1);
    if (!session) return c.json({ message: "Session not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), session.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    await db
        .update(questions)
        .set({ status: newStatus, updatedBy: c.get("userId") })
        .where(eq(questions.generatedSessionId, session_id));

    return c.json(mapSession(session), 200);
};

generatedSessionAPI.safeOpenapi(bulkChangeSessionStatusSpec, bulkChangeSessionStatusHandler);
