import type { QuestionSchema } from "@lms/shared/spec/question.spec";
import {
    checkQuestionTitleSpec,
    createQuestionSpec,
    getQuestionsByProcessSpec,
    updateQuestionSpec,
} from "@lms/shared/spec/question.spec";
import { and, eq, ilike, inArray, isNotNull, isNull } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { questionOptions, questions, tags } from "../db/schema/content_questions.ts";
import { questionTags } from "../db/schema/jointables.ts";
import { processes } from "../db/schema/users_processes.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { mapTag } from "./tag.ts";

export const questionAPI = new SafeOpenAPIHono();

// # Helpers

async function attachOptions(questionId: string) {
    return db
        .select()
        .from(questionOptions)
        .where(eq(questionOptions.questionId, questionId))
        .orderBy(questionOptions.sortOrder);
}

async function attachTags(questionId: string) {
    const rows = await db
        .select({ tag: tags })
        .from(questionTags)
        .innerJoin(tags, eq(questionTags.tagId, tags.id))
        .where(eq(questionTags.questionId, questionId));
    return rows.map(row => mapTag(row.tag));
}

async function attachTagsBatch(questionIds: string[]): Promise<Map<string, ReturnType<typeof mapTag>[]>> {
    if (questionIds.length === 0) return new Map();
    const rows = await db
        .select({ tag: tags, questionId: questionTags.questionId })
        .from(questionTags)
        .innerJoin(tags, eq(questionTags.tagId, tags.id))
        .where(inArray(questionTags.questionId, questionIds));
    const map = new Map<string, ReturnType<typeof mapTag>[]>();
    for (const row of rows) {
        const list = map.get(row.questionId) ?? [];
        list.push(mapTag(row.tag));
        map.set(row.questionId, list);
    }
    return map;
}

async function attachOptionsBatch(
    questionIds: string[],
): Promise<Map<string, (typeof questionOptions.$inferSelect)[]>> {
    if (questionIds.length === 0) return new Map();
    const rows = await db
        .select()
        .from(questionOptions)
        .where(inArray(questionOptions.questionId, questionIds))
        .orderBy(questionOptions.sortOrder);
    const map = new Map<string, typeof rows>();
    for (const opt of rows) {
        const list = map.get(opt.questionId) ?? [];
        list.push(opt);
        map.set(opt.questionId, list);
    }
    return map;
}

function mapQuestion(
    question: typeof questions.$inferSelect,
    options: (typeof questionOptions.$inferSelect)[],
    tagList: ReturnType<typeof mapTag>[],
): z.infer<typeof QuestionSchema> {
    return {
        ...question,
        options,
        tags: tagList,
        createdAt: question.createdAt.toISOString(),
        updatedAt: question.updatedAt.toISOString(),
    };
}

// # Create Question

const createQuestionHandler: SafeRouteHandler<typeof createQuestionSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), body.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [question] = await db
        .insert(questions)
        .values({
            text: body.text,
            type: body.type,
            processId: body.processId,
            allowMultiple: body.allowMultiple,
            correctAnswerNote: body.correctAnswerNote,
            subjectiveGuideline: body.subjectiveGuideline,
            maxMarks: body.maxMarks,
            difficulty: body.difficulty,
            createdBy: c.get("userId"),
            updatedBy: c.get("userId"),
        })
        .returning();

    if (body.options && body.options.length > 0) {
        await db
            .insert(questionOptions)
            .values(
                body.options.map((opt, i) => ({
                    questionId: question.id,
                    text: opt.text,
                    isCorrect: opt.isCorrect,
                    sortOrder: i,
                })),
            );
    }

    if (body.tagIds && body.tagIds.length > 0) {
        await db
            .insert(questionTags)
            .values(body.tagIds.map(tagId => ({ questionId: question.id, tagId })))
            .onConflictDoNothing();
    }

    const options = await attachOptions(question.id);
    const tagList = await attachTags(question.id);
    return c.json(mapQuestion(question, options, tagList), 201);
};

questionAPI.safeOpenapi(createQuestionSpec, createQuestionHandler);

// # Update Question

const protectedFields = ["text", "type", "allowMultiple", "maxMarks", "options"] as const;

const updateQuestionHandler: SafeRouteHandler<typeof updateQuestionSpec> = async c => {
    const { question_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(questions).where(eq(questions.id, question_id)).limit(1);
    if (!existing) return c.json({ message: "Question not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), existing.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    if (existing.status !== "Draft") {
        const touchedProtected = protectedFields.some(f => f in body && body[f] !== undefined);
        if (touchedProtected) {
            return c.json({ message: "Cannot modify protected fields on a non-Draft question" }, 422);
        }
    }

    if (existing.type === "Subjective" && body.options && body.options.length > 0) {
        return c.json({ message: "Cannot add options to a Subjective question" }, 422);
    }

    const { options: _options, ...questionFields } = body;
    const [updated] = await db
        .update(questions)
        .set({ ...questionFields, updatedBy: c.get("userId") })
        .where(eq(questions.id, question_id))
        .returning();

    if (body.options) {
        await db.delete(questionOptions).where(eq(questionOptions.questionId, question_id));
        if (body.options.length > 0) {
            await db
                .insert(questionOptions)
                .values(
                    body.options.map((opt, i) => ({
                        questionId: question_id,
                        text: opt.text,
                        isCorrect: opt.isCorrect,
                        sortOrder: i,
                    })),
                );
        }
    }

    const options = await attachOptions(question_id);
    const tagList = await attachTags(question_id);
    return c.json(mapQuestion(updated, options, tagList), 200);
};

questionAPI.safeOpenapi(updateQuestionSpec, updateQuestionHandler);

// # Check Question Text Availability

const checkQuestionTitleHandler: SafeRouteHandler<typeof checkQuestionTitleSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const { title } = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const existing = await db
        .select()
        .from(questions)
        .where(and(eq(questions.processId, process_id), eq(questions.text, title)))
        .limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

questionAPI.safeOpenapi(checkQuestionTitleSpec, checkQuestionTitleHandler);

// # Get Questions By Process

const getQuestionsByProcessHandler: SafeRouteHandler<typeof getQuestionsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const tagIds = query.tagIds?.length ? query.tagIds : undefined;

    const conditions = and(
        eq(questions.processId, process_id),
        query.type ? eq(questions.type, query.type) : undefined,
        query.status ? eq(questions.status, query.status) : undefined,
        query.difficulty ? eq(questions.difficulty, query.difficulty) : undefined,
        query.query ? ilike(questions.text, `%${query.query}%`) : undefined,
        query.source === "Manual" ? isNull(questions.generatedSessionId) : undefined,
        query.source === "AI" ? isNotNull(questions.generatedSessionId) : undefined,
        tagIds
            ? inArray(
                  questions.id,
                  db
                      .select({ questionId: questionTags.questionId })
                      .from(questionTags)
                      .where(inArray(questionTags.tagId, tagIds)),
              )
            : undefined,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const result = await db.select().from(questions).where(conditions).limit(limit).offset(offset);
    const optionsMap = await attachOptionsBatch(result.map(q => q.id));
    const tagsMap = await attachTagsBatch(result.map(q => q.id));
    return c.json(
        result.map(q => mapQuestion(q, optionsMap.get(q.id) ?? [], tagsMap.get(q.id) ?? [])),
        200,
    );
};

questionAPI.safeOpenapi(getQuestionsByProcessSpec, getQuestionsByProcessHandler);
