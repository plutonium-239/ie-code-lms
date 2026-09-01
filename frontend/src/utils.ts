// Helpers for direct-to-S3 uploads via presigned URLs (see docs/flows/upload-pipeline.md).

import { assignmentTypeValues, type publishStatusValues, type uploadUseCaseValues } from "@lms/shared/enums";

import { client } from "./api/api-client";

export type UploadUseCase = (typeof uploadUseCaseValues)[number];

export type BadgeStatus = "completed" | "in-progress" | "overdue" | "pending";
type PublishStatus = (typeof publishStatusValues)[number];

// Maps a publish-status enum value to the StatusBadge variant that matches its semantics.
// "Deleted" has no natural badge mapping, so it falls through to "pending".
export function statusValue(s: PublishStatus): BadgeStatus {
    if (s === "Published") return "completed";
    if (s === "Draft") return "in-progress";
    if (s === "Archived") return "overdue";
    return "pending";
}

export const TASK_CONTENT_BADGE: Record<(typeof assignmentTypeValues)[number], BadgeStatus> = {
    Content: "in-progress",
    Task: "pending",
};

// Must match MAX_FILE_SIZE in backend/src/modules/upload.ts
export const MAX_UPLOAD_SIZE = 200 * 1024 * 1024;

// The frontend and the media CDN are served from the same domain, so an S3 key resolves directly.
export function assetUrl(s3Key: string): string {
    return `/${s3Key}`;
}

// PUT content to a presigned S3 URL. The Content-Type is signed as a query parameter in the URL,
// so it must match what the backend signed or S3 rejects the request. The x-amz-tagging header is
// also embedded in the URL as a query parameter — do NOT send it as a request header, or S3 will
// reject it as an unsigned header.
export async function uploadToS3(uploadUrl: string, content: Blob): Promise<void> {
    const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": content.type || "application/octet-stream" },
        body: content,
    });
    if (!res.ok) throw new Error(`Upload failed with status ${res.status}`);
}

export async function uploadFile(file: File, useCase: UploadUseCase, processId?: string): Promise<string> {
    const contentType = file.type || "application/octet-stream";
    const res = await client.asset.upload.$post({
        json: { filename: file.name, contentType, contentLength: file.size, useCase, processId },
    });
    if (res.status !== 200) throw new Error(res.data.message ?? "Failed to request upload URL");
    await uploadToS3(res.data.uploadUrl, file);
    return res.data.s3Key;
}

export function debounce<T>(f: (...args: T[]) => unknown, ms: number) {
    let id: number;
    return (...args: T[]) => {
        clearTimeout(id);
        id = setTimeout(() => {
            f(...args);
        }, ms);
    };
}
