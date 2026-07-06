import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import env from "../config/env";
import { valkeyCache } from "./valkey-cache";

const client = new Client({ connectionString: env.DATABASE_URL });

await client.connect();

const cache = env.VALKEY_URL ? valkeyCache({ url: env.VALKEY_URL, global: true, globalTtl: 60_000 }) : undefined;

export const db = drizzle({ client, cache });
