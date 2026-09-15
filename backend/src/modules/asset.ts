import { randomUUID } from "node:crypto";
import path from "node:path";

import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { presignedUploadSpec } from "@lms/shared/spec/asset.spec.ts";
import { and, eq, inArray } from "drizzle-orm";

import env from "../config/env.ts";
import { db } from "../db/client.ts";
import { userProcesses } from "../db/schema/jointables.ts";
import { isProcessAdmin, isSuperAdmin, isTrainerOrAdmin } from "../utils/general.ts";
import type { SafeRouteHandler } from "../utils/route-typing.ts";
import { SafeOpenAPIHono } from "../utils/route-typing.ts";
import { s3 } from "../utils/s3.ts";

export const assetAPI = new SafeOpenAPIHono();

const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200 MB
const UPLOAD_URL_TTL = 600; // 10 minutes

// # Presigned Upload URL

const presignedUploadHandler: SafeRouteHandler<typeof presignedUploadSpec> = async c => {
    const { filename, contentType, contentLength, useCase, processId } = c.req.valid("json");
    const userId = c.get("userId");

    if (contentLength > MAX_FILE_SIZE) return c.json({ message: "File exceeds the 200 MB size limit" }, 422);

    const authorized = await checkPermission(useCase, processId, userId);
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

// # Permission helpers

async function checkPermission(useCase: string, processId: string | undefined, userId: string): Promise<boolean> {
    if (await isSuperAdmin(userId)) return true;

    switch (useCase) {
        // Content authoring is Trainer/Admin work in the owning process; without a process to
        // attribute the upload to, only a super admin may proceed.
        case "course-content":
            return processId ? isTrainerOrAdmin(userId, processId) : false;

        case "process-banner":
        case "process-profile-picture":
            return processId ? isProcessAdmin(userId, processId) : false;

        // Profile pictures are self-service, so any staff-level role can upload one.
        case "user-profile-picture": {
            const rows = await db
                .select({ processId: userProcesses.processId })
                .from(userProcesses)
                .where(and(eq(userProcesses.userId, userId), inArray(userProcesses.role, ["Admin", "Trainer"])))
                .limit(1);
            return rows.length > 0;
        }

        default:
            return false;
    }
}
