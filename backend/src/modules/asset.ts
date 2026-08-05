import { randomUUID } from "node:crypto";
import path from "node:path";

import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { presignedUploadSpec } from "@lms/shared/spec/asset.spec.ts";
import { and, eq, inArray } from "drizzle-orm";

import env from "../config/env.ts";
import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { users } from "../db/schema/users_processes.ts";
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing.ts";
import { s3 } from "../utils/s3.ts";

export const assetAPI = new SafeOpenAPIHono();

const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200 MB
const UPLOAD_URL_TTL = 600; // 10 minutes

// ── Presigned Upload URL ──────────────────────────────

const presignedUploadHandler: SafeRouteHandler<typeof presignedUploadSpec> = async c => {
    const { filename, contentType, contentLength, useCase, processId } = c.req.valid("json");
    const userId = c.get("userId");

    if (contentLength > MAX_FILE_SIZE) return c.json({ message: "File exceeds the 200 MB size limit" }, 422);

    const [user] = await db.select({ permissions: users.permissions }).from(users).where(eq(users.id, userId)).limit(1);
    const permissions = user?.permissions ?? [];

    const authorized = await checkPermission(useCase, processId, userId, permissions);
    if (!authorized) return c.json({ message: "You do not have permission for this upload use case" }, 403);

    const ext = path.extname(filename).toLowerCase();
    const s3Key = `media/uploads/${useCase}/${randomUUID()}${ext}`;

    const command = new PutObjectCommand({
        Bucket: env.AWS_S3_BUCKET_NAME,
        Key: s3Key,
        ContentType: contentType,
        Tagging: "status=unclaimed",
        ContentLength: contentLength,
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: UPLOAD_URL_TTL });

    return c.json({ uploadUrl, s3Key }, 200);
};

assetAPI.safeOpenapi(presignedUploadSpec, presignedUploadHandler);

// ── Permission helpers ────────────────────────────────

async function checkPermission(
    useCase: string,
    processId: string | undefined,
    userId: string,
    permissions: string[],
): Promise<boolean> {
    if (permissions.includes("All")) return true;

    switch (useCase) {
        case "course-content":
            return permissions.includes("Add Content");

        case "process-banner":
        case "process-profile-picture": {
            if (!processId) return false;
            const [up] = await db
                .select()
                .from(userProcesses)
                .where(and(eq(userProcesses.userId, userId), eq(userProcesses.processId, processId)))
                .limit(1);
            return up?.role === "Admin";
        }

        case "user-profile-picture": {
            const [up] = await db
                .select()
                .from(userProcesses)
                .where(and(eq(userProcesses.userId, userId), inArray(userProcesses.role, ["Admin", "Trainer"])))
                .limit(1);
            return !!up;
        }

        default:
            return false;
    }
}
