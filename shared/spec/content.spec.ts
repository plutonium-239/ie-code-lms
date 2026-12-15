import { createRoute, z } from "@hono/zod-openapi";

import { contentTypeValues, difficultyLevelValues, publishStatusValues, taggingStatusValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";
import { TagSchema } from "./tag.spec";

// Shared Content Schema
export const ContentSchema = z
    .object({
        id: z.uuid(),
        title: z.string(),
        type: z.enum(contentTypeValues),
        videoLength: z.int().nullish(),
        difficultyLevel: z.enum(difficultyLevelValues),
        taggingStatus: z.enum(taggingStatusValues),
        duration: z.int().nullish(),
        description: z.string().nullish(),
        url: z.string().nullish(),
        s3Key: z.string().nullish(),
        extractedTextS3Key: z.string().nullish(),
        processId: z.uuid(),
        status: z.enum(publishStatusValues),
        tags: z.array(TagSchema).default([]),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("content");

// # Create Content

const createContentReqSchema = ContentSchema.pick({
    title: true,
    type: true,
    difficultyLevel: true,
    processId: true,
    description: true,
    duration: true,
    url: true,
    s3Key: true,
}).extend({ videoLength: z.int().optional() });

export const createContentSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Content.name],
    request: { body: { content: { "application/json": { schema: createContentReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: ContentSchema } },
            description: "Content created successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new content item",
});

// # Update Content

const updateContentReqSchema = ContentSchema.pick({
    title: true,
    difficultyLevel: true,
    description: true,
    status: true,
})
    .extend({ videoLength: z.int().optional() })
    .partial();

export const updateContentSpec = createRoute({
    method: "patch",
    path: "/update/{content_id}",
    tags: [APITags.Content.name],
    request: {
        params: z.object({ content_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateContentReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: ContentSchema } },
            description: "Content updated successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Content not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update content metadata (file changes are not allowed)",
});

// # Get Content By Process

export const getContentByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Content.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z
            .object({
                page: z.coerce.number().int(),
                limit: z.coerce.number().int(),
                query: z.string(),
                type: z.enum(contentTypeValues),
                status: z.enum(publishStatusValues),
            })
            .partial(),
    },
    responses: {
        200: {
            content: { "application/json": { schema: ContentSchema.array() } },
            description: "List of content for the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated content items for a specific process",
});

// # Get Content By ID

export const getContentByIdSpec = createRoute({
    method: "get",
    path: "/{content_id}",
    tags: [APITags.Content.name],
    request: { params: z.object({ content_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: ContentSchema } }, description: "Content details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Content not found" },
    },
    description: "Get a specific content item by ID",
});

// # Check Title Availability

export const checkContentTitleSpec = createRoute({
    method: "get",
    path: "/check-title/{process_id}",
    tags: [APITags.Content.name],
    request: { params: z.object({ process_id: z.uuid() }), query: z.object({ title: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the title is available",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
    },
    description: "Check if a content title is available in a process",
});

export const contentSpecs = {
    prefix: "/content",
    routes: [createContentSpec, updateContentSpec, getContentByProcessSpec, getContentByIdSpec, checkContentTitleSpec],
} as const satisfies SpecGroup;
