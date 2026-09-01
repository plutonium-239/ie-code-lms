<script lang="ts">
    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { identifyUser } from "@/posthogAnalytics";
    import { setSession, type ProcessRole } from "@/stores/auth.svelte";
    import { navigate } from "@/stores/router";

    // Login form state
    let empId = $state("");
    let password = $state("");
    let loading = $state(false);
    let error = $state<string | null>(null);

    // Authenticate the user via the login API, fetch the user record, store the session, and navigate to the process picker
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!empId || !password) return;
        loading = true;
        error = null;
        try {
            const res = await client.auth.login.$post({ json: { empId, password } });
            if (res.status === 200) {
                const data = res.data as { roles: Record<string, string>; isTempPassword: boolean };
                const meRes = await client.user.me.$get({});
                if (meRes.status === 200) {
                    const me = meRes.data as { id: string; name: string; email: string | null; empId: string };
                    setSession(me, data.roles as Record<string, ProcessRole>, data.isTempPassword);
                    identifyUser(me.empId, me);
                    void navigate(data.isTempPassword ? "/set-password" : "/processes");
                }
            } else if (res.status === 401) {
                error = (res.data as { message: string })?.message ?? "Invalid employee ID or password";
            } else {
                error = (res.data as { message: string })?.message ?? "Sign in failed. Please try again.";
            }
        } catch {
            error = "Unable to reach the server. Please try again.";
        } finally {
            loading = false;
        }
    }
</script>

<div class="min-h-screen flex flex-col items-center justify-center px-6 py-20 gap-16">
    <!-- Brand -->
    <div class="text-center">
        <h1 class="font-display text-3xl font-bold tracking-tight text-primary">LMS</h1>
    </div>

    <!-- Sign-in card -->
    <div class="w-full max-w-[440px] bg-surface-container-low border border-outline-variant rounded-md p-6">
        <div class="mb-6">
            <h2 class="font-display text-xl font-bold leading-snug text-fg mb-1.5">Welcome back</h2>
            <p class="text-sm text-on-surface-variant leading-relaxed">
                Sign in with your employee ID and password to continue.
            </p>
        </div>

        {#if error}
            <div
                class="mb-5 rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container"
                role="alert"
            >
                {error}
            </div>
        {/if}

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <TextInput
                    id="empId"
                    label="Employee ID"
                    placeholder="EMP00001"
                    autocomplete="username"
                    required
                    uppercase
                    bind:value={empId}
                />
            </div>

            <div>
                <TextInput
                    id="password"
                    type="password"
                    label="Password"
                    placeholder="Enter your password"
                    autocomplete="current-password"
                    required
                    bind:value={password}
                />
            </div>

            <div class="flex justify-end">
                <a href="#forgot-password" class="text-sm text-primary hover:underline font-body">Forgot password?</a>
            </div>

            <Button type="submit" disabled={loading || !empId || !password} onclick={() => {}}>
                {loading ? "Signing in…" : "Sign in"}
            </Button>
        </form>

        <div
            class="mt-6 rounded-md px-5 py-4 text-sm leading-relaxed bg-secondary-container text-on-secondary-container"
        >
            First-time users should sign in with the temporary password shared by their administrator.
        </div>
    </div>

    <!-- Marketing copy -->
    <p class="text-sm text-on-surface-variant text-center max-w-md leading-relaxed">
        Equip your team with the knowledge to grow. Streamlined training, real-time progress, and actionable insights —
        all in one place.
    </p>
</div>
