import type { RouteConfig } from "@hono/zod-openapi";
import { z } from "zod";

import { assignmentTypeValues, attemptStatusValues, attemptTypeValues } from "../enums";

// Shared Error Schema for reusable 4xx/5xx responses
export const ErrorSchema = z.object({ message: z.string() });

export type SpecGroup = { prefix: string; routes: readonly RouteConfig[] };

// A `meta_assignments` row — the shared metadata for an assignment or course item.
export const MetaAssignmentSchema = z
    .object({
        id: z.uuid(),
        type: z.enum(assignmentTypeValues),
        taskId: z.uuid().optional(),
        contentId: z.uuid().optional(),
        title: z.string().optional(),
        maxAttempts: z.number().int(),
        passingPercentage: z.number().int().optional(),
        isPractice: z.boolean().nullable(),
        dueDate: z.iso.datetime(),
    })
    .openapi("metaAssignment");

export const baseAttemptSchema = z.object({
    id: z.uuid(),
    attemptNumber: z.int(),
    status: z.enum(attemptStatusValues),
    completedAt: z.iso.datetime().nullish(),
    marks: z.int().nullish(),
    percentageScore: z.number().nullish(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});

// TODO: push the above nullish fields into non-nullable fields in the discriminated union (like createMetaAss..)

// An `attempts` row. Omits `answers` and `rand_questions` (exposed by the quiz routes).

// check comment on _assignmentTypeValuesZod (assignment spec) for zod enum reasoning
const _attemptTypeZodEnum = z.enum(attemptTypeValues);

export const AttemptSchema = z
    .discriminatedUnion("type", [
        baseAttemptSchema.extend({
            type: z.literal(_attemptTypeZodEnum.enum.Assignment),
            assignmentId: z.uuid(),
            enrollmentId: z.null(),
            itemId: z.null(),
        }),
        baseAttemptSchema.extend({
            type: z.literal(_attemptTypeZodEnum.enum.CourseItem),
            assignmentId: z.null(),
            enrollmentId: z.uuid(),
            itemId: z.uuid(),
        }),
    ])
    .openapi("attempt");
