import type { ContentSchema } from "@lms/shared/spec/content.spec";
import {
    checkContentTitleSpec,
    createContentSpec,
    getContentByIdSpec,
    getContentByProcessSpec,
    updateContentSpec,
} from "@lms/shared/spec/content.spec";
import { and, eq, ilike } from "drizzle-orm";
import type { z } from "zod";

import { db } from "../db/client.ts";
import { contents, tags } from "../db/schema/content_questions.ts";
import { contentTags } from "../db/schema/jointables.ts";
import { processes } from "../db/schema/users_processes.ts";
import { autoTagContentAsync } from "../utils/ai.ts";
import { isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { promoteObject } from "../utils/s3.ts";
import { mapTag } from "./tag.ts";

export const contentAPI = new SafeOpenAPIHono();

async function mapContent(content: typeof contents.$inferSelect): Promise<z.infer<typeof ContentSchema>> {
    const contentTagRows = await db
        .select({ tag: tags })
        .from(contentTags)
        .innerJoin(tags, eq(contentTags.tagId, tags.id))
        .where(eq(contentTags.contentId, content.id));

    return {
        ...content,
        tags: contentTagRows.map(row => mapTag(row.tag)),
        createdAt: content.createdAt.toISOString(),
        updatedAt: content.updatedAt.toISOString(),
    };
}

// NOTE: trainee access to individual content reads is not yet gated. The Player fetches content
// via GET /{content_id}; gating it requires the assigned-check work (docs/flows/authorization.md).

// # Create Content

const createContentHandler: SafeRouteHandler<typeof createContentSpec> = async c => {
    const body = c.req.valid("json");

    if (!(await isTrainerOrAdmin(c.get("userId"), body.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, body.processId)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const [content] = await db
        .insert(contents)
        .values({ ...body, createdBy: c.get("userId"), updatedBy: c.get("userId") })
        .returning();

    if (content.s3Key) {
        await promoteObject(content.s3Key);
        const processTags = await db.select({ name: tags.name }).from(tags).where(eq(tags.processId, body.processId));
        autoTagContentAsync({
            id: content.id,
            title: content.title,
            content_type: content.type,
            s3_key: content.s3Key,
            available_tags: processTags.map(t => t.name),
            description: content.description,
        });
    }

    return c.json(await mapContent(content), 201);
};

contentAPI.safeOpenapi(createContentSpec, createContentHandler);

// # Update Content

const updateContentHandler: SafeRouteHandler<typeof updateContentSpec> = async c => {
    const { content_id } = c.req.valid("param");
    const body = c.req.valid("json");

    const [existing] = await db.select().from(contents).where(eq(contents.id, content_id)).limit(1);
    if (!existing) return c.json({ message: "Content not found" }, 404);

    if (!(await isTrainerOrAdmin(c.get("userId"), existing.processId))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [updated] = await db
        .update(contents)
        .set({ ...body, updatedBy: c.get("userId") })
        .where(eq(contents.id, content_id))
        .returning();

    return c.json(await mapContent(updated), 200);
};

contentAPI.safeOpenapi(updateContentSpec, updateContentHandler);

// # Get Content By Process

const getContentByProcessHandler: SafeRouteHandler<typeof getContentByProcessSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const query = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const [process] = await db.select().from(processes).where(eq(processes.id, process_id)).limit(1);
    if (!process) return c.json({ message: "Process not found" }, 404);

    const conditions = and(
        eq(contents.processId, process_id),
        query.query ? ilike(contents.title, `%${query.query}%`) : undefined,
        query.type ? eq(contents.type, query.type) : undefined,
        query.status ? eq(contents.status, query.status) : undefined,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const result = await db.select().from(contents).where(conditions).limit(limit).offset(offset);
    return c.json(await Promise.all(result.map(mapContent)), 200);
};

contentAPI.safeOpenapi(getContentByProcessSpec, getContentByProcessHandler);

// # Get Content By ID

const getContentByIdHandler: SafeRouteHandler<typeof getContentByIdSpec> = async c => {
    const { content_id } = c.req.valid("param");
    const [content] = await db.select().from(contents).where(eq(contents.id, content_id)).limit(1);
    if (!content) return c.json({ message: "Content not found" }, 404);
    return c.json(await mapContent(content), 200);
};

contentAPI.safeOpenapi(getContentByIdSpec, getContentByIdHandler);

// # Check Title Availability

const checkContentTitleHandler: SafeRouteHandler<typeof checkContentTitleSpec> = async c => {
    const { process_id } = c.req.valid("param");
    const { title } = c.req.valid("query");

    if (!(await isTrainerOrAdmin(c.get("userId"), process_id))) {
        return c.json({ message: "Not authorized" }, 403);
    }

    const existing = await db
        .select()
        .from(contents)
        .where(and(eq(contents.processId, process_id), eq(contents.title, title)))
        .limit(1);

    return c.json({ available: existing.length === 0 }, 200);
};

contentAPI.safeOpenapi(checkContentTitleSpec, checkContentTitleHandler);
