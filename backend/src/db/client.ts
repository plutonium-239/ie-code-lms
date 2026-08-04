import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import env from "../config/env";
import { valkeyCache } from "./valkey-cache";

const pool = new Pool({
    connectionString: env.DATABASE_URL,
    // Lambda warm starts reuse the container across invocations, so keep the pool small.
    // 1 is plenty for a single-request Lambda; dev benefits from a few concurrent connections.
    max: env.NODE_ENV === "production" ? 1 : 5,
    idleTimeoutMillis: 30_000,
});

// Idle clients can error (e.g. server kill). Without a listener, pg re-throws
// and the process crashes. Log and move on — the pool replaces the client.
pool.on("error", err => {
    console.error("[db] idle pool client error:", err.message);
});

const cache = env.VALKEY_URL
    ? valkeyCache({ url: env.VALKEY_URL, keyPrefix: env.VALKEY_KEY_PREFIX, global: true, globalTtl: 60_000 })
    : undefined;

export const db = drizzle({ client: pool, cache });
