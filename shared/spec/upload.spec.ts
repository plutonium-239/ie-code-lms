import { createRoute, z } from "@hono/zod-openapi";

import { uploadUseCaseValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// # Request presigned upload URL

const presignedUploadReqSchema = z.object({
    filename: z.string(),
    contentType: z.string(),
    useCase: z.enum(uploadUseCaseValues),
    processId: z.uuid().optional(),
});

const presignedUploadResSchema = z
    .object({
        uploadUrl: z.url(),
        s3Key: z.string(),
    })
    .openapi("presignedUpload");

export const presignedUploadSpec = createRoute({
    method: "post",
    path: "/",
    tags: [APITags.Uploads.name],
    request: { body: { content: { "application/json": { schema: presignedUploadReqSchema } } } },
    responses: {
        200: {
            content: { "application/json": { schema: presignedUploadResSchema } },
            description: "Presigned S3 URL and object key for direct upload",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "User does not have permission for the requested upload use case",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description:
        "Request a presigned S3 PUT URL for direct file upload. " +
            "The uploaded object is tagged `status=unclaimed` (enforced via the signed `x-amz-tagging` header); " +
            "an S3 lifecycle rule expires untagged-as-claimed objects under the `uploads/` prefix after 1 day. " +
            "The consuming route (content create, process create/update, user update) promotes the object by " +
            "retagging it to `status=claimed`. Permission to request a URL depends on the `useCase`.",
});

export const uploadSpecs = {
    prefix: "/upload",
    routes: [presignedUploadSpec],
} as const satisfies SpecGroup;
