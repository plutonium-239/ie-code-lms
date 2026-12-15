import type { TagSchema, GeneratedTagSchema } from "@lms/shared/spec/tag.spec";
import {
    acceptContentTagsSpec,
    createTagSpec,
    getContentTagsSpec,
    getTagsByProcessSpec,
    reviewContentTagsSpec,
    updateTagSpec,
} from "@lms/shared/spec/tag.spec";
import { and, eq, ilike, inArray } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { contents, generatedContentTags, tags } from "../db/schema/content_questions.ts";
import { contentTags } from "../db/schema/jointables.ts";
import { processes } from "../db/schema/users_processes.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";

export const tagAPI = new SafeOpenAPIHono();

// # Helpers

export function generateColorFromName(name: string): string {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const h = Math.abs(hash) % 360;
    return `hsl(${h}, 65%, 50%)`;
}

export function mapTag(tag: typeof tags.$inferSelect): z.infer<typeof TagSchema> {
    return { ...tag, createdAt: tag.createdAt.toISOString(), updatedAt: tag.updatedAt.toISOString() };
}

function mapGeneratedTag(gt: typeof generatedContentTags.$inferSelect): z.infer<typeof GeneratedTagSchema> {
    return { ...gt, name: gt.tagName, createdAt: gt.createdAt.toISOString(), updatedAt: gt.updatedAt.toISOString() };
}

// # Create Tag

const createTagHandler: SafeRouteHandler<typeof createTagSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), body.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const names = body.tags.map(t => t.name);
    const existing = await db
        .select()
        .from(tags)
        .where(and(eq(tags.processId, body.processId), inArray(tags.name, names)));

    if (existing.length > 0) {
        return c.json({ message: "Tag already exists in this process" }, 409);
    }

    const created = await db
        .insert(tags)
        .values(
            body.tags.map(t => ({
                name: t.name,
                processId: body.processId,
                color: t.color ?? generateColorFromName(t.name),
                description: t.description,
                createdBy: c.get("userId"),
                updatedBy: c.get("userId"),
            })),
        )
        .returning();

    return c.json(created.map(mapTag), 201);
};

tagAPI.safeOpenapi(createTagSpec, createTagHandler);

// # Get Tags By Process

const getTagsByProcessHandler: SafeRouteHandler<typeof getTagsByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const conditions = and(eq(tags.processId, process_id), query.q ? ilike(tags.name, `%${query.q}%`) : undefined);

    const result = await db.select().from(tags).where(conditions);
    return c.json(result.map(mapTag), 200);
};

tagAPI.safeOpenapi(getTagsByProcessSpec, getTagsByProcessHandler);

// # Update Tag

const updateTagHandler: SafeRouteHandler<typeof updateTagSpec> = async c => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(tags).where(eq(tags.id, id)).limit(1);
    if (!existing) return c.json({ message: "Tag not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), existing.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [updated] = await db
        .update(tags)
        .set({ ...body, updatedBy: c.get("userId") })
        .where(eq(tags.id, id))
        .returning();

    return c.json(mapTag(updated), 200);
};

tagAPI.safeOpenapi(updateTagSpec, updateTagHandler);

// # Get Generated Content Tags

const getContentTagsHandler: SafeRouteHandler<typeof getContentTagsSpec> = async c => {
    const { content_id } = c.req.valid("param");

    const [content] = await db.select().from(contents).where(eq(contents.id, content_id)).limit(1);
    if (!content) return c.json({ message: "Content not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), content.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const generatedTags = await db
        .select()
        .from(generatedContentTags)
        .where(eq(generatedContentTags.contentId, content_id));

    return c.json(generatedTags.map(mapGeneratedTag), 200);
};

tagAPI.safeOpenapi(getContentTagsSpec, getContentTagsHandler);

// # Review Content Tags

const reviewContentTagsHandler: SafeRouteHandler<typeof reviewContentTagsSpec> = async c => {
    const body = c.req.valid("json");

    const [decisionTag] = await db
        .select({ processId: contents.processId })
        .from(generatedContentTags)
        .innerJoin(contents, eq(generatedContentTags.contentId, contents.id))
        .where(eq(generatedContentTags.id, body.decisions[0]?.tagId ?? "00000000-0000-0000-0000-000000000000"))
        .limit(1);
    if (decisionTag && !(await isTrainerOrAdmin(c.get("userId"), decisionTag.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const approveCount = body.decisions.filter(d => d.action === "approve").length;
    if (approveCount > 5) {
        return c.json({ message: "Cannot approve more than 5 tags at once" }, 422);
    }

    for (const decision of body.decisions) {
        await db
            .update(generatedContentTags)
            .set({ status: decision.action === "approve" ? "Selected" : "Rejected" })
            .where(eq(generatedContentTags.id, decision.tagId));
    }

    const tagIds = body.decisions.map(d => d.tagId);
    const updatedTags = await db.select().from(generatedContentTags).where(inArray(generatedContentTags.id, tagIds));

    return c.json(updatedTags.map(mapGeneratedTag), 200);
};

tagAPI.safeOpenapi(reviewContentTagsSpec, reviewContentTagsHandler);

// # Accept Content Tags

const acceptContentTagsHandler: SafeRouteHandler<typeof acceptContentTagsSpec> = async c => {
    const { content_id } = c.req.valid("param");

    const [content] = await db.select().from(contents).where(eq(contents.id, content_id)).limit(1);
    if (!content) return c.json({ message: "Content not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), content.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const generatedTags = await db
        .select()
        .from(generatedContentTags)
        .where(and(eq(generatedContentTags.contentId, content_id), eq(generatedContentTags.status, "Selected")));

    if (generatedTags.length === 0) {
        return c.json([], 200);
    }

    const tagNames = generatedTags.map(gt => gt.tagName);

    const existingTags = await db
        .select()
        .from(tags)
        .where(and(eq(tags.processId, content.processId), inArray(tags.name, tagNames)));
    const existingByName = new Map(existingTags.map(t => [t.name, t.id]));

    const tagsToCreate = generatedTags.filter(gt => !existingByName.has(gt.tagName));
    const createdTags =
        tagsToCreate.length > 0
            ? await db
                  .insert(tags)
                  .values(
                      tagsToCreate.map(gt => ({
                          name: gt.tagName,
                          processId: content.processId,
                          color: generateColorFromName(gt.tagName),
                          createdBy: c.get("userId"),
                          updatedBy: c.get("userId"),
                      })),
                  )
                  .returning()
            : [];

    const allTagIds = [...Array.from(existingByName.values()), ...createdTags.map(t => t.id)];
    const tagIdByName = new Map<string, string>();
    for (const t of existingTags) tagIdByName.set(t.name, t.id);
    for (const t of createdTags) tagIdByName.set(t.name, t.id);

    await db
        .insert(contentTags)
        .values(generatedTags.map(gt => ({ contentId: content_id, tagId: tagIdByName.get(gt.tagName)! })))
        .onConflictDoNothing();

    await db
        .update(contents)
        .set({ taggingStatus: "Approved", updatedBy: c.get("userId") })
        .where(eq(contents.id, content_id));

    const resultTags = await db.select().from(tags).where(inArray(tags.id, allTagIds));
    return c.json(resultTags.map(mapTag), 200);
};

tagAPI.safeOpenapi(acceptContentTagsSpec, acceptContentTagsHandler);
