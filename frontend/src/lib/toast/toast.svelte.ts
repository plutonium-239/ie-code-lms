// Ported from grail-ui's toast (https://github.com/grail-ui/grail-ui/blob/master/packages/grail-ui/src/toast/)
// Adapted to Svelte 5 runes. The store holds the toast list + imperative API; all pause/progress
// timing lives in the Toaster component (CSS animation + local paused state), so this module
// carries no timing/state machinery beyond the list itself.

import type { Snippet } from "svelte";

export type ToastType = "success" | "error" | "warning" | "loading" | "info";

export type ToastParams = {
    id: string;
    type: ToastType;
    duration: number;
    title?: string;
    description?: string;
    // Dismiss button content: a text label (rendered as a small styled button) or a snippet
    // (rendered as-is, so the caller owns the element + click handler, like grail-ui's sample).
    // When omitted, ToastItem renders a default X close icon.
    dismiss?: string | Snippet<[ToastParams]>;
    onClose?: () => void;
    onOpen?: () => void;
    onUpdate?: () => void;
};

export type ToastOptions = Partial<ToastParams>;

export type MaybeFunction<Value, Args> = Value | ((arg: Args) => Value);

export type PromiseOptions<Value> = {
    loading: ToastOptions;
    success: MaybeFunction<ToastOptions, Value>;
    error: MaybeFunction<ToastOptions, Error>;
};

export type ToastConfig = { max?: number };

export type ToastReturn = { toasts: ToastParams[]; toaster: Toaster };

export interface Toaster {
    find(id?: string): ToastParams | undefined;
    upsert(options: ToastOptions): string | undefined;
    update(id: string, options: ToastOptions): string | undefined;
    create(options: ToastOptions): string | undefined;
    dismiss(id?: string): void;
    promise<T>(promise: Promise<T>, options: PromiseOptions<T>, shared?: ToastOptions): Promise<T>;
    success(options: ToastOptions): string | undefined;
    error(options: ToastOptions): string | undefined;
    warning(options: ToastOptions): string | undefined;
    info(options: ToastOptions): string | undefined;
    loading(options: ToastOptions): string | undefined;
}

// ── Inlined utils ──

const idCounter: Record<string, number> = {};
function uniqueId(prefix = "uid") {
    if (!(prefix in idCounter)) idCounter[prefix] = 0;
    return `${prefix}_${++idCounter[prefix]}`;
}

const defaultTimeouts: Record<ToastType, number> = {
    info: 5000,
    error: 5000,
    success: 4000,
    warning: 5000,
    loading: Infinity,
};

function getToastDuration(duration: number | undefined, type: ToastType) {
    return duration ?? defaultTimeouts[type];
}

function runIfFn<T, Arg>(v: T | ((arg: Arg) => T), arg: Arg): T {
    return (typeof v === "function" ? (v as (arg: Arg) => T)(arg) : v) as T;
}

// ── Factory ──

function normalizeOptions(options: ToastOptions): ToastParams {
    const { id = uniqueId("toast"), type = "info", duration, ...rest } = options;
    return { id, type, duration: getToastDuration(duration, type), ...rest };
}

export function createToast(initConfig?: ToastConfig): ToastReturn {
    const { max = Number.MAX_SAFE_INTEGER } = initConfig ?? {};

    let toasts = $state<ToastParams[]>([]);

    const toaster: Toaster = {
        create(options) {
            const params = normalizeOptions(options);
            if (toaster.find(params.id)) return;
            toasts = toasts.length === max ? [...toasts.slice(1), params] : [...toasts, params];
            params.onOpen?.();
            return params.id;
        },
        find(id) {
            return toasts.find(t => t.id === id);
        },
        update(id, options) {
            if (!toaster.find(id)) return;
            toasts = toasts.map(t => (t.id === id ? normalizeOptions({ id, ...options }) : t));
            options.onUpdate?.();
            return id;
        },
        upsert(options) {
            const { id } = options;
            return id && toaster.find(id) ? toaster.update(id, options) : toaster.create(options);
        },
        dismiss(id) {
            const dismissed = id ? toasts.filter(t => t.id === id) : toasts;
            dismissed.forEach(t => t.onClose?.());
            toasts = id ? toasts.filter(t => t.id !== id) : [];
        },
        loading(options) {
            return toaster.upsert({ ...options, type: "loading" });
        },
        success(options) {
            return toaster.upsert({ ...options, type: "success" });
        },
        error(options) {
            return toaster.upsert({ ...options, type: "error" });
        },
        warning(options) {
            return toaster.upsert({ ...options, type: "warning" });
        },
        info(options) {
            return toaster.upsert({ ...options, type: "info" });
        },
        promise(promise, options, shared = {}) {
            const id = toaster.loading({ ...shared, ...options.loading });
            promise
                .then(response => {
                    const successOptions = runIfFn(options.success, response);
                    toaster.success({ ...shared, ...successOptions, id });
                })
                .catch(error => {
                    const errorOptions = runIfFn(options.error, error);
                    toaster.error({ ...shared, ...errorOptions, id });
                });
            return promise;
        },
    };

    return {
        get toasts() {
            return toasts;
        },
        toaster,
    };
}

// ── Default singleton instance ──
// Spreads the toaster's imperative API (create/upsert/update/find/dismiss/success/error/warning/
// loading/promise) and exposes the reactive `toasts` list for the Toaster component to render.

const _toast = createToast();

export const toast = {
    ..._toast.toaster,
    get toasts() {
        return _toast.toasts;
    },
};
