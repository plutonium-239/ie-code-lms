import path from "path";

import { apiClientPlugin } from "@lms/shared/api-client-plugin";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { Features } from "lightningcss";
import { router } from "sv-router/vite-plugin";
import { defineConfig, loadEnv } from "vite";
import { z } from "zod";

const envSchema = z.object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().default(3001),
});

export default defineConfig(({ mode }) => {
    const parsed = envSchema.safeParse(loadEnv(mode, process.cwd(), "")); // load all envs (prefix = "")

    if (!parsed.success) {
        console.error("Invalid environment variables:", JSON.stringify(z.treeifyError(parsed.error)));
        process.exit(1);
    }

    return {
        plugins: [
            tailwindcss(),
            svelte(),
            router({ path: "src/routes" }),
            apiClientPlugin({ output: "src/api/api-client.ts", specDir: "../shared/spec" }),
        ],
        css: { lightningcss: { exclude: Features.LightDark } },
        resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
        // strictPort is needed because of S3 presigned url CORS config
        server: {
            port: parsed.data.PORT,
            strictPort: true,
            proxy: {
                "/api": { target: "http://localhost:3000", changeOrigin: true, rewrite: p => p.replace(/^\/api/, "") },
                "/media": { target: "https://d36gk4lyovvr3f.cloudfront.net/", changeOrigin: true },
            },
        },
        mode: parsed.data.NODE_ENV,
        clearScreen: false,
    };
});
