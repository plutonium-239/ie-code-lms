import { mount } from "svelte";

import "./lib/styles/design-system.tailwind.css";
import { configureApiClient } from "./api/call";
import App from "./App.svelte";
import { initPosthog } from "./posthogAnalytics";
import { initSentry } from "./sentryMonitoring";

// Sentry first: it installs the global error handlers, so anything that throws
// during the rest of start-up is still reported.
initSentry();
initPosthog();

configureApiClient({});

const app = mount(App, { target: document.getElementById("app")! });

export default app;
