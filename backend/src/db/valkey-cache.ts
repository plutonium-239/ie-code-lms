import { captureException, flush, startSpan } from "@sentry/bun";
import { entityKind, is, Table } from "drizzle-orm";
import { getTableName } from "drizzle-orm";
import { Cache } from "drizzle-orm/cache/core";
import type { CacheConfig } from "drizzle-orm/cache/core/types";
import IORedis from "ioredis";

export class ValkeyCache extends Cache {
    static readonly [entityKind]: string = "ValkeyCache";
    private globalTtl: number = 1000;
    private usedTablesPerKey: Record<string, Set<string>> = {};

    constructor(
        private kv: IORedis = new IORedis(),
        opts?: { globalTtl?: number; global?: boolean },
    ) {
        super();
        if (opts?.globalTtl) this.globalTtl = opts.globalTtl;
        this.useGlobally = opts?.global ?? false;
    }

    private useGlobally: boolean = false;

    override strategy(): "explicit" | "all" {
        return this.useGlobally ? "all" : "explicit";
    }

    // Sentry's Cache dashboard keys off these exact op names and cache.* attributes.
    override async get(key: string): Promise<any[] | undefined> {
        return startSpan({ op: "cache.get", name: "cache.get", attributes: { "cache.key": [key] } }, async span => {
            let res: string | null;
            try {
                res = await this.kv.get(key);
            } catch {
                // a dead cache is a miss, the query falls through to PG
                return undefined;
            }
            if (res === null) {
                span?.setAttribute("cache.hit", false);
                return undefined;
            }
            try {
                const value = JSON.parse(res);
                span?.setAttribute("cache.hit", true);
                span?.setAttribute("cache.item_size", res.length);
                return value;
            } catch {
                span?.setAttribute("cache.hit", false);
                return undefined;
            }
        });
    }

    override async put(
        key: string,
        response: any,
        tables: string[],
        isTag: boolean = false,
        config?: CacheConfig,
    ): Promise<void> {
        const ttl = config?.px ?? (config?.ex ? config.ex * 1000 : this.globalTtl);
        const payload = JSON.stringify(response);

        try {
            await startSpan(
                {
                    op: "cache.put",
                    name: "cache.put",
                    attributes: { "cache.key": [key], "cache.item_size": payload.length },
                },
                () => this.kv.set(key, payload, "PX", ttl),
            );
        } catch {
            return;
        }

        for (const table of tables) {
            const keys = this.usedTablesPerKey[table];
            if (keys === undefined) {
                this.usedTablesPerKey[table] = new Set([key]);
            } else {
                keys.add(key);
            }
        }
    }

    override async onMutate(params: {
        tags: string | string[];
        tables: string | string[] | Table<any> | Table<any>[];
    }): Promise<void> {
        const tagsArray = params.tags ? (Array.isArray(params.tags) ? params.tags : [params.tags]) : [];

        const tablesArray = params.tables ? (Array.isArray(params.tables) ? params.tables : [params.tables]) : [];

        const keysToDelete = new Set<string>();
        for (const table of tablesArray) {
            const tableName = is(table, Table) ? getTableName(table) : (table as string);
            const keys = this.usedTablesPerKey[tableName] ?? [];
            for (const key of keys) keysToDelete.add(key);
        }

        if (keysToDelete.size > 0 || tagsArray.length > 0) {
            const evicted = [...tagsArray, ...keysToDelete];
            // One span for the whole pipeline, because that is one round trip.
            try {
                await startSpan(
                    { op: "cache.remove", name: "cache.remove", attributes: { "cache.key": evicted } },
                    () => {
                        const pipeline = this.kv.pipeline();
                        for (const key of evicted) {
                            pipeline.del(key);
                        }
                        return pipeline.exec();
                    },
                );
            } catch {
                // keep the index so a later mutation retries the eviction
                return;
            }

            for (const table of tablesArray) {
                const tableName = is(table, Table) ? getTableName(table) : (table as string);
                this.usedTablesPerKey[tableName]?.clear();
            }
        }
    }
}

export function valkeyCache(opts?: { url?: string; db?: number; globalTtl?: number; global?: boolean }): ValkeyCache {
    // ioredis issues SELECT <db> on connect, isolating this app's keyspace on a shared Valkey endpoint.
    // Requires a non cluster mode instance.
    const redis = opts?.url
        ? new IORedis(opts.url, { db: opts?.db, maxRetriesPerRequest: 1 })
        : new IORedis({ db: opts?.db, maxRetriesPerRequest: 1 });
    // the error event fires on every reconnect attempt, so report once per outage, not per attempt
    let reportedDown = false;
    redis.on("error", err => {
        console.error("[!] Redis cache connection error", err);
        if (reportedDown) return;
        reportedDown = true;
        // fires outside any request scope, so the 5xx flush never runs for it
        captureException(err);
        void flush(2000);
    });
    redis.on("ready", () => {
        reportedDown = false;
    });
    return new ValkeyCache(redis, opts);
}
