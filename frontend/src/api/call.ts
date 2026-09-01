// Runtime fetch implementation for the generated API client.
// The generated client (api-client.ts) calls this with concrete prefix, path, method, and input.
// Type safety comes from the generated function signatures; this is loosely typed at runtime.

// Runtime fetch implementation for the generated API client.
// The generated client (api-client.ts) calls this with concrete prefix, path, method, and input.
// Type safety comes from the generated function signatures; this is loosely typed at runtime.

export type CallInput = { param?: Record<string, string>; query?: Record<string, unknown>; json?: unknown };

export type CallResult = { status: number; data: unknown };

let defaultHeaders: Record<string, string> = {};

export function configureApiClient(opts: { headers?: Record<string, string> }) {
    if (opts.headers !== undefined) defaultHeaders = opts.headers;
}

export async function callImpl<T = CallResult>(
    prefix: string,
    path: string,
    method: string,
    input?: CallInput,
    arrayQueryKeys: string[] = [],
): Promise<T> {
    // /api prefix is stripped by the CloudFront /api/* behavior before forwarding to Lambda
    let url = `/api${prefix}${path}`;

    if (input?.param) {
        for (const [key, value] of Object.entries(input.param)) {
            url = url.replace(`{${key}}`, encodeURIComponent(value));
        }
    }

    if (input?.query) {
        const params = new URLSearchParams();
        const arrayKeys = new Set(arrayQueryKeys);
        for (const [key, value] of Object.entries(input.query)) {
            if (value === undefined) continue;
            if (arrayKeys.has(key)) {
                const items = (Array.isArray(value) ? value : [value]).filter(v => v !== undefined);
                for (const item of items) params.append(key, String(item));
                if (items.length === 1) {
                    // Hono's query validator only yields an array when a key occurs 2+ times,
                    // so a single-element array needs to get encoded as the key twice
                    params.append(key, String(items[0]));
                }
            } else {
                params.append(key, String(value));
            }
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
    // same-origin: cookies attach automatically
    const res = await fetch(url, { method, headers, body });

    if (res.status === 204 || (res.status === 201 && res.headers.get("Content-Length") === "0")) {
        return { status: res.status, data: null } as T;
    }

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;

    return { status: res.status, data } as T;
}
