import { startSpan } from "@sentry/bun";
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

// Sentry's pg instrumentation hooks the module loader, which the minified single-file bundle removes.
// Pooled clients are reused, so the WeakSet stops a re-checkout from nesting another wrapper.
const traced = new WeakSet<object>();

function traceQueries<T extends { query: (...args: never[]) => unknown }>(target: T): T {
    if (traced.has(target)) return target;
    traced.add(target);

    const query = target.query.bind(target) as (...args: unknown[]) => unknown;
    target.query = ((...args: unknown[]) => {
        const first = args[0];
        // Parameterised SQL, so every execution of a query groups as one entry in Sentry.
        const sql = typeof first === "string" ? first : (first as { text?: string } | undefined)?.text;
        return startSpan({ op: "db.query", name: sql ?? "query", attributes: { "db.system": "postgresql" } }, () =>
            query(...args),
        );
    }) as T["query"];

    return target;
}

traceQueries(pool);

// db.transaction() runs its statements on a checked-out client, bypassing pool.query.
const connect = pool.connect.bind(pool);
pool.connect = ((...args: unknown[]) => {
    const client = connect(...(args as []));
    return client instanceof Promise ? client.then(traceQueries) : client;
}) as typeof pool.connect;

const cache = env.VALKEY_URL
    ? valkeyCache({ url: env.VALKEY_URL, db: env.VALKEY_LOGICAL_DB, global: true, globalTtl: 60_000 })
    : undefined;

export const db = drizzle({ client: pool, cache });
