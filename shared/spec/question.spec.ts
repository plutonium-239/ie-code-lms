import { createRoute, z } from "@hono/zod-openapi";

import { difficultyLevelValues, publishStatusValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";
import { TagSchema } from "./tag.spec";

// Question Option Schema
export const QuestionOptionSchema = z.object({
    id: z.uuid(),
    text: z.string(),
    isCorrect: z.boolean(),
    sortOrder: z.number().int(),
});

// Shared Question Schema
export const QuestionSchema = z
    .object({
        id: z.uuid(),
        text: z.string(),
        type: z.enum(["Objective", "Subjective"]),
        processId: z.uuid(),
        allowMultiple: z.boolean(),
        correctAnswerNote: z.string().nullish(),
        subjectiveGuideline: z.string().nullish(),
        maxMarks: z.number().int(),
        difficulty: z.enum(difficultyLevelValues),
        status: z.enum(publishStatusValues),
        generatedSessionId: z.uuid().nullish(),
        options: z.array(QuestionOptionSchema),
        tags: z.array(TagSchema).default([]),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("question");

// # Create Question

const createQuestionReqSchema = QuestionSchema.pick({
    text: true,
    type: true,
    processId: true,
    allowMultiple: true,
    correctAnswerNote: true,
    subjectiveGuideline: true,
    maxMarks: true,
    difficulty: true,
})
    .extend({
        options: z.array(z.object({ text: z.string(), isCorrect: z.boolean() })).optional(),
        tagIds: z.array(z.uuid()).optional(),
    })
    .refine(
        data =>
            (data.type === "Objective" && (data.options?.length ?? 0) > 0) ||
            (data.type === "Subjective" && (data.options?.length ?? 0) === 0),
        {
            message: "Options must be provided when type='Objective' and must not be provided when type='Subjective'",
            path: ["options"],
        },
    );

export const createQuestionSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Questions.name],
    request: { body: { content: { "application/json": { schema: createQuestionReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: QuestionSchema } },
            description: "Question created successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new question",
});

// # Update Question

const updateQuestionReqSchema = QuestionSchema.pick({
    text: true,
    type: true,
    allowMultiple: true,
    correctAnswerNote: true,
    subjectiveGuideline: true,
    maxMarks: true,
    difficulty: true,
    status: true,
})
    .extend({ options: z.array(z.object({ text: z.string(), isCorrect: z.boolean() })) })
    // cannot add type-options refinement here because type might not be passed in the update
    .partial();

export const updateQuestionSpec = createRoute({
    method: "patch",
    path: "/update/{question_id}",
    tags: [APITags.Questions.name],
    request: {
        params: z.object({ question_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateQuestionReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: QuestionSchema } },
            description: "Question updated successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Question not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update a question by ID",
});

// # Check Title (Text) Availability

export const checkQuestionTitleSpec = createRoute({
    method: "get",
    path: "/check-title/{process_id}",
    tags: [APITags.Questions.name],
    request: { params: z.object({ process_id: z.uuid() }), query: z.object({ title: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the question text is available",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
    },
    description: "Check if a question title is available in a process",
});

// # Get Questions By Process

export const getQuestionsByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Questions.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z.object({
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
            source: z.enum(["Manual", "AI"]).optional(),
            type: z.enum(["Objective", "Subjective"]).optional(),
            status: z.enum(["Draft", "Published", "Archived", "Deleted"]).optional(),
            difficulty: z.enum(["Beginner", "Intermediate", "Advanced"]).optional(),
            tagIds: z.array(z.uuid()).optional(),
            query: z.string().optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: QuestionSchema.array() } },
            description: "List of questions for the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated questions for a specific process",
});

export const questionSpecs = {
    prefix: "/question",
    routes: [createQuestionSpec, updateQuestionSpec, checkQuestionTitleSpec, getQuestionsByProcessSpec],
} as const satisfies SpecGroup;
