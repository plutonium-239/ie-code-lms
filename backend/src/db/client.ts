import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import env from "../config/env";
import { startSpan } from "../config/sentry.ts";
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

// Wrapping `query` traces the entire query surface without touching a single
// call site, because Drizzle's node-postgres driver runs every statement
// through the object it is handed. (Sentry cannot do this itself here — see
// the explanation in config/sentry.ts.)
//
// The span name is the parameterised SQL Drizzle generates, values still as
// $1/$2 placeholders, so every execution of a query groups together in
// Sentry's Queries view instead of splitting into one entry per argument.
//
// The pool hands out and REUSES client objects, so instrumenting one on every
// checkout would nest a fresh wrapper inside the last and report each query
// several times. This set makes wrapping idempotent.
const instrumented = new WeakSet<object>();

function instrumentQueryable<T extends { query: (...args: never[]) => unknown }>(target: T): T {
    if (instrumented.has(target)) return target;
    instrumented.add(target);

    const original = target.query.bind(target) as (...args: unknown[]) => unknown;

    // pg types `query` as a set of overloads (text, config object, and
    // callback forms). Arguments are forwarded untouched, so the cast only
    // avoids restating all of them.
    target.query = ((...args: unknown[]) => {
        const first = args[0];
        const sql = typeof first === "string" ? first : (first as { text?: string } | undefined)?.text;
        return startSpan(
            {
                op: "db.query",
                name: sql ?? "query",
                attributes: { "db.system": "postgresql", ...(sql ? { "db.statement": sql } : {}) },
            },
            () => original(...args),
        );
    }) as T["query"];

    return target;
}

function instrumentPool(target: Pool): Pool {
    instrumentQueryable(target);

    // db.transaction() checks a client out of the pool and issues its
    // statements against THAT client, bypassing pool.query entirely — so
    // without this, everything inside a transaction is missing from the trace.
    const originalConnect = target.connect.bind(target);
    target.connect = ((...args: unknown[]) => {
        const result = originalConnect(...(args as []));
        // Promise form (what Drizzle uses). The callback form is left alone.
        return result instanceof Promise ? result.then(client => instrumentQueryable(client)) : result;
    }) as typeof target.connect;

    return target;
}

const cache = env.VALKEY_URL
    ? valkeyCache({ url: env.VALKEY_URL, db: env.VALKEY_LOGICAL_DB, global: true, globalTtl: 60_000 })
    : undefined;

export const db = drizzle({ client: instrumentPool(pool), cache });
