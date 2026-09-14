import type { userPermissionValues, userRoleValues } from "@lms/shared/enums";

export type Permission = (typeof userPermissionValues)[number];
export type ProcessRole = (typeof userRoleValues)[number];

export type CurrentUser = {
    id: string;
    name: string;
    email: string | null;
    empId: string;
    profilePicture?: string;
    permissions?: Permission[];
};

type AuthState = {
    user: CurrentUser | null;
    roles: Record<string, ProcessRole>;
    bootstrapped: boolean;
    isTempPassword: boolean;
};

const ROLES_KEY = "lms-roles";

function loadRoles(): Record<string, ProcessRole> {
    try {
        const raw = localStorage.getItem(ROLES_KEY);
        if (!raw) return {};
        return JSON.parse(raw) as Record<string, ProcessRole>;
    } catch {
        return {};
    }
}

let state = $state<AuthState>({ user: null, roles: loadRoles(), bootstrapped: false, isTempPassword: false });

let bootstrappingPromise: Promise<void> | null = null;

/**
 * Run a one-time bootstrap async block. Subsequent callers await the same in-flight promise; after it completes,
 * `state.bootstrapped` is `true` and the function is a no-op.
 */
export async function bootstrap(fn: () => Promise<void>): Promise<void> {
    if (state.bootstrapped) return;
    if (bootstrappingPromise) return bootstrappingPromise;
    bootstrappingPromise = (async () => {
        try {
            await fn();
        } finally {
            state.bootstrapped = true;
            bootstrappingPromise = null;
        }
    })();
    return bootstrappingPromise;
}

export function setSession(user: CurrentUser, roles: Record<string, ProcessRole>, isTempPassword = false) {
    state.user = user;
    state.roles = roles;
    state.isTempPassword = isTempPassword;
    localStorage.setItem(ROLES_KEY, JSON.stringify(roles));
}

export function clearSession() {
    state.user = null;
    state.roles = {};
    state.isTempPassword = false;
    localStorage.removeItem(ROLES_KEY);
}

export function getAuth() {
    return state;
}
