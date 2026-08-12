import { mount } from "svelte";

import "./lib/styles/design-system.tailwind.css";
import { configureApiClient } from "./api/call";
import { initAnalytics } from "./lib/analytics";
import App from "./App.svelte";

initAnalytics();

// VITE_API_URL is baked in at build time by the deploy workflow — the Lambda
// Function URL of the matching environment. localhost is only the local-dev
// fallback; hardcoding it here unconditionally would override the deployed URL.
configureApiClient({ baseUrl: import.meta.env.VITE_API_URL ?? "http://localhost:3000" });

const app = mount(App, { target: document.getElementById("app")! });

export default app;
