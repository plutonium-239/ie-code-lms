import { createRoute, z } from "@hono/zod-openapi";

import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared Tag Schema
export const TagSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        processId: z.uuid(),
        color: z.string(),
        description: z.string().nullish(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("tag");

// # Create Tag

const createTagReqSchema = z.object({
    tags: TagSchema.pick({ name: true, color: true, description: true }).partial({ color: true }).array(),
    processId: TagSchema.shape.processId,
});

export const createTagSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Tags.name],
    request: { body: { content: { "application/json": { schema: createTagReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: TagSchema.array() } },
            description: "Tags created successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        409: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Tag already exists in this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new tag for a process",
});

// # Get Tags By Process

export const getTagsByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Tags.name],
    request: { params: z.object({ process_id: z.uuid() }), query: z.object({ q: z.string().optional() }) },
    responses: {
        200: {
            content: { "application/json": { schema: TagSchema.array() } },
            description: "List of tags for the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get tags for a specific process",
});

// # Update Tag

const updateTagReqSchema = TagSchema.pick({ name: true, color: true, description: true }).partial();

export const updateTagSpec = createRoute({
    method: "patch",
    path: "/update/{id}",
    tags: [APITags.Tags.name],
    request: {
        params: z.object({ id: z.uuid() }),
        body: { content: { "application/json": { schema: updateTagReqSchema } } },
    },
    responses: {
        200: { content: { "application/json": { schema: TagSchema } }, description: "Tag updated successfully" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Tag not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update a tag by ID",
});

export const GeneratedTagSchema = z
    .object({
        id: z.uuid(),
        name: z.string(),
        contentId: z.uuid(),
        status: z.string(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("generated_tag");

// # Get Content Tags (Staging)

export const getContentTagsSpec = createRoute({
    method: "get",
    path: "/content-generated/{content_id}",
    tags: [APITags.Tags.name, APITags.AITagging.name],
    request: { params: z.object({ content_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: GeneratedTagSchema.array() } },
            description: "List of content tags",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Content not found" },
    },
    description: "Get AI-generated staging tags for a specific content item",
});

// # Review Content Tags

const reviewContentTagsReqSchema = z.object({
    decisions: z.object({ tagId: z.uuid(), action: z.enum(["approve", "reject"]) }).array(),
});

export const reviewContentTagsSpec = createRoute({
    method: "put",
    path: "/content-generated/review",
    tags: [APITags.Tags.name, APITags.AITagging.name],
    request: { body: { content: { "application/json": { schema: reviewContentTagsReqSchema } } } },
    responses: {
        200: {
            content: { "application/json": { schema: GeneratedTagSchema.array() } },
            description: "Tags reviewed successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Approve or reject staging tags for content",
});

// # Accept Content Tags

export const acceptContentTagsSpec = createRoute({
    method: "patch",
    path: "/content-generated/accept/{content_id}",
    tags: [APITags.Tags.name, APITags.AITagging.name],
    request: { params: z.object({ content_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: TagSchema.array() } },
            description: "Tags approved and moved to standard tags",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Content not found" },
    },
    description: "Move staging tags to standard tags for content",
});

export const tagSpecs = {
    prefix: "/tag",
    routes: [
        createTagSpec,
        getTagsByProcessSpec,
        updateTagSpec,
        getContentTagsSpec,
        reviewContentTagsSpec,
        acceptContentTagsSpec,
    ],
} as const satisfies SpecGroup;
