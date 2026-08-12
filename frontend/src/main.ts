import { mount } from "svelte";

import "./lib/styles/design-system.tailwind.css";
import { configureApiClient } from "./api/call";
import App from "./App.svelte";

configureApiClient({ baseUrl: "http://localhost:3000" });

const app = mount(App, { target: document.getElementById("app")! });

export default app;
