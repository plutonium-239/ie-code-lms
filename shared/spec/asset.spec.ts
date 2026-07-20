import { createRoute, z } from "@hono/zod-openapi";

import { uploadUseCaseValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// # Request presigned upload URL

const presignedUploadReqSchema = z.object({
    filename: z.string(),
    contentType: z.string(),
    contentLength: z.number().int().positive(),
    useCase: z.enum(uploadUseCaseValues),
    processId: z.uuid().optional(),
});

export const presignedUploadSpec = createRoute({
    method: "post",
    path: "/upload",
    tags: [APITags.Assets.name],
    request: { body: { content: { "application/json": { schema: presignedUploadReqSchema } } } },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ uploadUrl: z.url(), s3Key: z.string() }) } },
            description: "Presigned S3 URL and object key for direct upload",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "User does not have permission for the requested upload use case",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description:
        "Request a presigned S3 PUT URL for direct file upload. See docs/flows/upload-pipeline.md for more info.",
});

export const assetSpecs = { prefix: "/asset", routes: [presignedUploadSpec] } as const satisfies SpecGroup;
