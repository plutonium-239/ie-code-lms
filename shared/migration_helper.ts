/**
 * Create a new dated DB migration file under shared/db-defn/.
 *
 * Naming follows the existing convention: `migration-YYYY-MM-DD.psql`.
 * If a migration already exists for today, a `_2`, `_3`, ... suffix is added.
 *
 * Usage (from repo root):
 *   bun run shared/migration_helper.ts [description...]
 *
 * The optional free-text description becomes the leading `--` header comment.
 * Without one, a placeholder comment is written so the author remembers to
 * describe what the migration does before committing.
 *
 * The file is created with BEGIN;/COMMIT; scaffolding so the migration is a
 * single transaction by construction.
 */

import { existsSync, readdirSync, writeFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import process from "process";

const DB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "db-defn");

function todayISODate(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

/** Return the next available migration filename for the given date. */
function nextMigrationName(date: string): string {
    const prefix = `migration-${date}`;
    const existing = readdirSync(DB_DIR)
        .filter(f => f === `${prefix}.psql` || f.startsWith(`${prefix}_`) && f.endsWith(".psql"))
        .sort();

    if (existing.length === 0) return `${prefix}.psql`;

    // base exists → first numbered suffix is _2
    const nextSuffix = existing.length + 1;
    return `${prefix}_${nextSuffix}.psql`;
}

function buildTemplate(description: string | undefined): string {
    const header = description?.trim() || "<describe what this migration does and why>";
    return `-- ${header}\nBEGIN;\n\n-- TODO: write the migration SQL here\n\nCOMMIT;\n`;
}

function main(): void {
    if (!existsSync(DB_DIR)) {
        console.error(`db-defn directory not found at ${DB_DIR}`);
        process.exit(1);
    }

    const date = todayISODate();
    const name = nextMigrationName(date);
    const description = process.argv.slice(2).join(" ").trim() || undefined;
    const content = buildTemplate(description);
    const target = join(DB_DIR, name);

    writeFileSync(target, content, "utf8");
    console.log(`Created ${target}`);
}

main();
