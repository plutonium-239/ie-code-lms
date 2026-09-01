<script lang="ts">
    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { getAuth } from "@/stores/auth.svelte";
    import { navigate } from "@/stores/router";

    const auth = getAuth();

    let newPassword = $state("");
    let confirmPassword = $state("");
    let loading = $state(false);
    let error = $state<string | null>(null);

    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!newPassword || !confirmPassword) return;
        if (newPassword !== confirmPassword) {
            error = "Passwords don't match.";
            return;
        }
        loading = true;
        error = null;
        try {
            const res = await client.auth.setPassword.$post({ json: { newPassword, confirmPassword } });
            if (res.status === 204) {
                auth.isTempPassword = false;
                void navigate("/processes");
            } else {
                error = (res.data as { message?: string })?.message ?? "Failed to set password.";
            }
        } catch {
            error = "Unable to reach the server. Please try again.";
        } finally {
            loading = false;
        }
    }
</script>

<svelte:head>
    <title>Set New Password</title>
</svelte:head>

<div class="min-h-screen flex flex-col items-center justify-center px-6 py-20 gap-16">
    <!-- Brand -->
    <div class="text-center">
        <h1 class="font-display text-3xl font-bold tracking-tight text-primary">LMS</h1>
    </div>

    <!-- Set-password card -->
    <div class="w-full max-w-[440px] bg-surface-container-low border border-outline-variant rounded-md p-6">
        <div class="mb-6">
            <h2 class="font-display text-xl font-bold leading-snug text-fg mb-1.5">Set your password</h2>
            <p class="text-sm text-on-surface-variant leading-relaxed">
                Your first-time login needs a new password before continuing.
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
                    id="new-password"
                    type="password"
                    label="New Password"
                    placeholder="Enter your new password"
                    autocomplete="new-password"
                    required
                    bind:value={newPassword}
                />
            </div>

            <div>
                <TextInput
                    id="confirm-password"
                    type="password"
                    label="Confirm Password"
                    placeholder="Re-enter your new password"
                    autocomplete="new-password"
                    required
                    bind:value={confirmPassword}
                />
            </div>

            <Button type="submit" disabled={loading || !newPassword || !confirmPassword} onclick={() => {}}>
                {loading ? "Saving…" : "Set Password"}
            </Button>
        </form>
    </div>
</div>
