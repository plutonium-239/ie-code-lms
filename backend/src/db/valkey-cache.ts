import * as Sentry from "@sentry/bun";
import { entityKind, is, Table } from "drizzle-orm";
import { getTableName } from "drizzle-orm";
import { Cache } from "drizzle-orm/cache/core";
import type { CacheConfig } from "drizzle-orm/cache/core/types";
import IORedis from "ioredis";

export class ValkeyCache extends Cache {
    static readonly [entityKind]: string = "ValkeyCache";
    private globalTtl: number = 1000;
    private usedTablesPerKey: Record<string, string[]> = {};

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

    // The op names and cache.* attributes below are not decorative — they are
    // exactly what Sentry's Cache dashboard keys off to compute hit rate and
    // time saved. Renaming them silently empties that dashboard.
    override async get(key: string): Promise<any[] | undefined> {
        return Sentry.startSpan({ op: "cache.get", name: key, attributes: { "cache.key": [key] } }, async span => {
            const res = await this.kv.get(key);
            span.setAttribute("cache.hit", res !== null);
            if (res === null) return undefined;
            span.setAttribute("cache.item_size", res.length);
            try {
                return JSON.parse(res);
            } catch {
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

        await Sentry.startSpan(
            {
                op: "cache.put",
                name: key,
                attributes: { "cache.key": [key], "cache.item_size": payload.length },
            },
            () => this.kv.set(key, payload, "PX", ttl),
        );

        for (const table of tables) {
            const keys = this.usedTablesPerKey[table];
            if (keys === undefined) {
                this.usedTablesPerKey[table] = [key];
            } else {
                keys.push(key);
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
            // Emitting a span per key would inflate the trace with work the
            // network never actually did separately.
            await Sentry.startSpan(
                {
                    op: "cache.remove",
                    name: `evict ${evicted.length} key(s)`,
                    attributes: { "cache.key": evicted },
                },
                () => {
                    const pipeline = this.kv.pipeline();
                    for (const tag of tagsArray) {
                        pipeline.del(tag);
                    }
                    for (const key of keysToDelete) {
                        pipeline.del(key);
                    }
                    return pipeline.exec();
                },
            );

            for (const table of tablesArray) {
                const tableName = is(table, Table) ? getTableName(table) : (table as string);
                this.usedTablesPerKey[tableName] = [];
            }
        }
    }
}

export function valkeyCache(opts?: { url?: string; db?: number; globalTtl?: number; global?: boolean }): ValkeyCache {
    // ioredis issues SELECT <db> on connect, isolating this app's keyspace on a shared Valkey endpoint.
    // Requires a non cluster mode instance.
    const redis = opts?.url ? new IORedis(opts.url, { db: opts?.db }) : new IORedis({ db: opts?.db });
    redis.on("error", err => {
        console.error("[!] Redis cache connection error", err);
    });
    return new ValkeyCache(redis, opts);
}
