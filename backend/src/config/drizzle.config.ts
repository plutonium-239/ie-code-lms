import "dotenv/config";
import { defineConfig } from "drizzle-kit";

// this config is for drizzle-kit - to generate the types from the db, not for the db connection.
export default defineConfig({
    out: "./drizzle",
    schema: "./src/db/schema.ts",
    dialect: "postgresql",
    dbCredentials: { url: process.env.DATABASE_URL! },
});
