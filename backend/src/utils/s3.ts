import { PutObjectTaggingCommand, S3Client } from "@aws-sdk/client-s3";
import { captureException, flush } from "@sentry/bun";

import env from "../config/env.ts";

export const s3 = new S3Client({
    region: env.AWS_REGION,
    credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
});

const base = env.CLOUDFRONT_BASE_URL.replace(/\/$/, "");

export function getPublicUrl(s3Key: string): string {
    return `${base}/${s3Key}`;
}

export async function promoteObject(s3Key: string): Promise<void> {
    try {
        await s3.send(
            new PutObjectTaggingCommand({
                Bucket: env.AWS_S3_BUCKET_NAME,
                Key: s3Key,
                Tagging: { TagSet: [{ Key: "status", Value: "claimed" }] },
            }),
        );
    } catch (err) {
        console.error(`[S3] Failed to promote object ${s3Key}:`, err);
        // callers return 2xx, so the 5xx flush never runs for it
        captureException(err);
        void flush(2000);
    }
}
