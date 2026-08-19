import { userPermissionValues, userRoleValues } from "@lms/shared/enums";

import { identifySentryUser } from "@/sentryMonitoring";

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

type AuthState = { user: CurrentUser | null; roles: Record<string, ProcessRole>; bootstrapped: boolean };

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

let state = $state<AuthState>({ user: null, roles: loadRoles(), bootstrapped: false });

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

export function setSession(user: CurrentUser, roles: Record<string, ProcessRole>) {
    state.user = user;
    state.roles = roles;
    localStorage.setItem(ROLES_KEY, JSON.stringify(roles));
    // Attribution is attached HERE rather than at the login screen because
    // routes/hooks.ts also calls this to restore a session on reload. Wiring it
    // to the login form alone would leave every refreshed tab reporting errors
    // anonymously for the rest of the session.
    identifySentryUser(user.empId, user.email ?? undefined);
}

export function clearSession() {
    state.user = null;
    state.roles = {};
    localStorage.removeItem(ROLES_KEY);
}

export function getAuth() {
    return state;
}
