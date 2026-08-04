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
    AWS_CF_PRIVATE_KEY: z.string(),

    VALKEY_URL: z.url().optional(),
    // The ElastiCache endpoint is SHARED with the old application, whose keys
    // are un-prefixed. Prefixing every key this app writes is what keeps the
    // two keyspaces from colliding. Override per environment (e.g. "lms:dev:"
    // vs "lms:prod:") when several deployments share the same cache.
    VALKEY_KEY_PREFIX: z.string().default("lms:"),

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
