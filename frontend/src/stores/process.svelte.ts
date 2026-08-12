import type { ProcessSchema } from "@lms/shared/spec/process.spec";
import type { z } from "zod";

import { client } from "@/api/api-client";

import { getAuth } from "./auth.svelte";

export type Process = z.infer<typeof ProcessSchema>;

type ProcessMapState = {
    byCode: Record<string, Process>;
    byId: Record<string, Process>;
    loaded: boolean;
    loading: boolean;
    error: string | null;
};

let state = $state<ProcessMapState>({ byCode: {}, byId: {}, loaded: false, loading: false, error: null });

function canFetchAll(): boolean {
    return getAuth().user?.permissions?.includes("All") ?? false;
}

function setFromList(processes: Process[]) {
    const byCode: Record<string, Process> = {};
    const byId: Record<string, Process> = {};
    for (const p of processes) {
        byCode[p.code] = p;
        byId[p.id] = p;
    }
    state.byCode = byCode;
    state.byId = byId;
    state.loaded = true;
}

export function getProcessMap() {
    return state;
}

export function getProcessByCode(code: string): Process | undefined {
    return state.byCode[code];
}

export function getProcessById(id: string): Process | undefined {
    return state.byId[id];
}

export async function loadProcessMap(force = false) {
    if (state.loading) return;
    if (state.loaded && !force) return;

    const auth = getAuth();
    if (!auth.user) {
        state.error = "Not authenticated.";
        return;
    }

    state.loading = true;
    state.error = null;
    try {
        const res = canFetchAll()
            ? await client.process.all.$get({})
            : await client.process.userProcesses.$get({ param: { user_id: auth.user.id } });
        if (res.status === 200) {
            setFromList(res.data as Process[]);
        } else {
            state.error = "Failed to load processes.";
            state.loaded = false;
        }
    } catch {
        state.error = "Unable to reach the server.";
        state.loaded = false;
    } finally {
        state.loading = false;
    }
}

export function upsertProcess(process: Process) {
    state.byCode = { ...state.byCode, [process.code]: process };
    state.byId = { ...state.byId, [process.id]: process };
}

export function removeProcess(code: string) {
    const p = state.byCode[code];
    if (!p) return;
    const { [code]: _, ...restByCode } = state.byCode;
    const { [p.id]: __, ...restById } = state.byId;
    state.byCode = restByCode;
    state.byId = restById;
}

export function clearProcessMap() {
    state.byCode = {};
    state.byId = {};
    state.loaded = false;
    state.loading = false;
    state.error = null;
}
