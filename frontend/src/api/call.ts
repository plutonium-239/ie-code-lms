// Runtime fetch implementation for the generated API client.
// The generated client (api-client.ts) calls this with concrete prefix, path, method, and input.
// Type safety comes from the generated function signatures; this is loosely typed at runtime.

// Runtime fetch implementation for the generated API client.
// The generated client (api-client.ts) calls this with concrete prefix, path, method, and input.
// Type safety comes from the generated function signatures; this is loosely typed at runtime.

import { reportApiFailure } from "../sentryMonitoring";

export type CallInput = {
    param?: Record<string, string>;
    query?: Record<string, unknown>;
    json?: unknown;
};

export type CallResult = {
    status: number;
    data: unknown;
};

let baseUrl = import.meta.env.VITE_API_URL;
let defaultHeaders: Record<string, string> = {};

export function configureApiClient(opts: {
    baseUrl?: string;
    headers?: Record<string, string>;
}) {
    if (opts.baseUrl !== undefined) baseUrl = opts.baseUrl;
    if (opts.headers !== undefined) defaultHeaders = opts.headers;
}

export async function callImpl<T = CallResult>(
    prefix: string,
    path: string,
    method: string,
    input?: CallInput,
): Promise<T> {
    let url = `${baseUrl}${prefix}${path}`;

    if (input?.param) {
        for (const [key, value] of Object.entries(input.param)) {
            url = url.replace(`{${key}}`, encodeURIComponent(value));
        }
    }

    if (input?.query) {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(input.query)) {
            if (value !== undefined) params.append(key, String(value));
        }
        const qs = params.toString();
        if (qs) url += `?${qs}`;
    }

    const headers: Record<string, string> = { ...defaultHeaders };
    let body: string | undefined;

    if (input?.json !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(input.json);
    }
    const res = await fetch(url, { method, headers, body, credentials: "include" });

    // A 5xx is returned to the caller like any other status rather than thrown,
    // so without this an entire class of failures would never be reported.
    // 4xx is left out on purpose: those are expected flow (401 before login,
    // 404 on a missing record) and would drown the real faults.
    if (res.status >= 500) {
        reportApiFailure(method, `${prefix}${path}`, res.status);
    }

    if (res.status === 204 || (res.status === 201 && res.headers.get("Content-Length") === "0")) {
        return { status: res.status, data: null } as T;
    }

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;

    return { status: res.status, data } as T;
}
