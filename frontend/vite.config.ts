import { apiClientPlugin } from "@lms/shared/api-client-plugin";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
    plugins: [svelte(), apiClientPlugin({ output: "src/api/api-client.ts", specDir: "../shared/spec" })],
});
