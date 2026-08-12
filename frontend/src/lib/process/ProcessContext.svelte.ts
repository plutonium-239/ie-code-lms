import { getContext, setContext } from "svelte";

import type { Process } from "@/stores/process.svelte";

const PROCESS_CONTEXT_KEY = Symbol("process");

export type ProcessContextValue = { process: () => Process | null };

export function setProcessContext(value: ProcessContextValue) {
    setContext(PROCESS_CONTEXT_KEY, value);
}

export function getProcessContext(): ProcessContextValue {
    const ctx = getContext<ProcessContextValue | undefined>(PROCESS_CONTEXT_KEY);
    if (!ctx) {
        throw new Error("getProcessContext called outside a process layout");
    }
    return ctx;
}
