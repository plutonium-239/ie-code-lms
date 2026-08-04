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

    override async get(key: string): Promise<any[] | undefined> {
        const res = await this.kv.get(key);
        if (res === null) return undefined;
        try {
            return JSON.parse(res);
        } catch {
            return undefined;
        }
    }

    override async put(
        key: string,
        response: any,
        tables: string[],
        isTag: boolean = false,
        config?: CacheConfig,
    ): Promise<void> {
        const ttl = config?.px ?? (config?.ex ? config.ex * 1000 : this.globalTtl);

        await this.kv.set(key, JSON.stringify(response), "PX", ttl);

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
            const pipeline = this.kv.pipeline();
            for (const tag of tagsArray) {
                pipeline.del(tag);
            }
            for (const key of keysToDelete) {
                pipeline.del(key);
            }
            await pipeline.exec();

            for (const table of tablesArray) {
                const tableName = is(table, Table) ? getTableName(table) : (table as string);
                this.usedTablesPerKey[tableName] = [];
            }
        }
    }
}

export function valkeyCache(opts?: {
    url?: string;
    keyPrefix?: string;
    globalTtl?: number;
    global?: boolean;
}): ValkeyCache {
    // keyPrefix is applied client-side to every key ARGUMENT (get/set/del —
    // everything this class issues), which namespaces this app on a Valkey
    // endpoint shared with other applications. Caveat if this class ever grows
    // key iteration: ioredis does NOT prefix SCAN/KEYS MATCH patterns — those
    // would need the prefix added manually.
    const redis = opts?.url
        ? new IORedis(opts.url, { keyPrefix: opts?.keyPrefix })
        : new IORedis({ keyPrefix: opts?.keyPrefix });
    return new ValkeyCache(redis, opts);
}
