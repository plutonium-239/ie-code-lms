import { createRoute, z } from "@hono/zod-openapi";

import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { AttemptSchema, ErrorSchema } from "./common";
import { QuestionOptionSchema, QuestionSchema } from "./question.spec";

// # Shared schemas

// `isCorrect` is optional: present when the caller may see the answer key (manager preview,
// or trainee in Practice mode). Omitted for trainees in Test mode.
const QuizOptionSchema = QuestionOptionSchema.extend({ isCorrect: z.boolean().optional() });

export const QuizQuestionSchema = QuestionSchema.omit({
    correctAnswerNote: true,
    createdAt: true,
    generatedSessionId: true,
    processId: true,
    status: true,
    subjectiveGuideline: true,
    tags: true,
    updatedAt: true,
})
    .extend({ options: z.array(QuizOptionSchema) })
    .openapi("quizQuestion");

export const AnswerSchema = z.object({ questionId: z.uuid(), selectedOptionIds: z.array(z.uuid()) });

// AttemptInfo — AttemptSchema extended with the saved answers payload.
export const AttemptInfoSchema = AttemptSchema.and(z.object({ answers: z.array(AnswerSchema).nullish() }));

// Disambiguates whether quiz_id is an assignment_id or a course_item_id.
const QuizAttemptTypeSchema = z.enum(["Assignment", "CourseItem"]);

// # Get Quiz Questions

export const getQuizQuestionsSpec = createRoute({
    method: "get",
    path: "/questions/{meta_assignment_id}",
    tags: [APITags.Questions.name],
    request: {
        params: z.object({ meta_assignment_id: z.uuid() }),
        query: z.object({ attempt_id: z.uuid().optional() }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: QuizQuestionSchema.array() } },
            description: "Questions for the quiz, respecting randomized selection",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Caller is neither the attempt owner nor a trainer/admin of the process",
        },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Meta-assignment or attempt not found",
        },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "The meta-assignment is not a Task type",
        },
    },
    description:
        "Fetch questions for a quiz. Without attempt_id: manager preview — returns the full pool with isCorrect always present (requires trainer/admin). " +
        "With attempt_id: trainee view — returns the attempt's rand_questions subset (if randomized) and omits isCorrect unless practice mode. " +
        "Ownership is verified by checking that the attempt's parent links back to the meta_assignment_id.",
});

// # Get Latest Attempt

export const getLatestAttemptSpec = createRoute({
    method: "get",
    path: "/attempt/latest/{type}/{quiz_id}",
    tags: [APITags.Questions.name],
    request: { params: z.object({ type: QuizAttemptTypeSchema, quiz_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: AttemptInfoSchema } },
            description: "The latest attempt for this quiz, if one exists",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Caller is not the assignee/enrollee for this quiz",
        },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "No attempt found for this quiz",
        },
    },
    description:
        "Resolve the latest attempt for a quiz identified by its assignment or course item id. " +
        "Used by the frontend to discover the attempt_id on mount.",
});

// # Get Attempt Info

export const getAttemptInfoSpec = createRoute({
    method: "get",
    path: "/attempt/{attempt_id}",
    tags: [APITags.Questions.name],
    request: { params: z.object({ attempt_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: AttemptInfoSchema } },
            description: "Attempt state, including saved answers while in progress or final answers once completed",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Caller is not the owner of this attempt",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Attempt not found" },
    },
    description:
        "Fetch the current state of a single quiz attempt. Returns the saved draft answers while " +
        "in progress and the final submitted answers once completed, enabling resume-after-refresh " +
        "and post-submit review.",
});

// # Sync Attempt (save draft)

const syncAttemptReqSchema = z.object({ answers: z.array(AnswerSchema) });

export const syncAttemptSpec = createRoute({
    method: "patch",
    path: "/sync/{attempt_id}",
    tags: [APITags.Questions.name],
    request: {
        params: z.object({ attempt_id: z.uuid() }),
        body: { content: { "application/json": { schema: syncAttemptReqSchema } } },
    },
    responses: {
        204: { description: "Draft saved" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Caller is not the owner of this attempt",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Attempt not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Attempt is not in progress; sync is only allowed while an attempt is active",
        },
    },
    description:
        "Save the trainee's current answers as a draft snapshot. Only valid while the attempt is " +
        "In Progress. Sync does not grade or change status — that happens only on submit.",
});

export const quizSpecs = {
    prefix: "/quiz",
    routes: [getQuizQuestionsSpec, getLatestAttemptSpec, getAttemptInfoSpec, syncAttemptSpec],
} as const satisfies SpecGroup;
