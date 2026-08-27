import { mount } from "svelte";

import "./lib/styles/design-system.tailwind.css";
import { configureApiClient } from "./api/call";
import App from "./App.svelte";
import { initPosthog } from "./posthogAnalytics";

initPosthog();

configureApiClient({});

const app = mount(App, { target: document.getElementById("app")! });

export default app;
