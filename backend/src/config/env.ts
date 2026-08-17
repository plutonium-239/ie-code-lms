import * as dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().default(3080),

    DATABASE_URL: z.url(),
    CLOUDFRONT_BASE_URL: z.url(),
    AI_SERVICE_URL: z.url(),

    JWT_SECRET_KEY: z.string(),
    JWT_EXPIRY: z.string().default("7d"),

    SMTP_EMAIL_USER: z.email(),
    SMTP_EMAIL_PASSWORD: z.string(),
    SMTP_HOST: z.string().default("smtp.gmail.com"),
    SMTP_PORT: z.coerce.number().default(587),

    AWS_ACCESS_KEY_ID: z.string(),
    AWS_SECRET_ACCESS_KEY: z.string(),
    AWS_REGION: z.string(),
    AWS_S3_BUCKET_NAME: z.string(),
    AWS_CF_KEY_PAIR_ID: z.string(),
    // the base64 encoded version of the private key, to preserve newlines.
    AWS_CF_PRIVATE_KEY: z.base64(),

    // Absent = Sentry disabled entirely (local dev, or an environment without
    // it configured). Never required, so a missing value degrades to no
    // telemetry rather than failing the boot.
    SENTRY_DSN: z.url().optional(),
    // Fraction of requests traced, 0–1. Unset lets config/sentry.ts pick a
    // per-environment default rather than forcing one here.
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).optional(),
    // Set to the image's commit SHA by the deploy workflow so events group by
    // deploy and match their uploaded source maps.
    SENTRY_RELEASE: z.string().optional(),

    VALKEY_URL: z.url().optional(),
    // The ElastiCache endpoint is SHARED with another application, which uses logical db 0.
    VALKEY_LOGICAL_DB: z.coerce.number().int().min(0).max(15).default(1),

    CORS_ORIGINS: z.string({
        error: "CORS_ORIGINS needs to be set in the environment. This can be a single origin or a comma separated list.",
    }),
});

const _parsedEnv = envSchema.safeParse(process.env);

if (!_parsedEnv.success) {
    console.error("Invalid environment variables:", JSON.stringify(z.treeifyError(_parsedEnv.error)));
    process.exit(1);
}

const env = _parsedEnv.data;
export default env;
