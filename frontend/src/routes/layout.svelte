<script lang="ts">
    import type { Snippet } from "svelte";

    import { toast, type ToastParams } from "@/lib/toast/toast.svelte";
    import Toaster from "@/lib/toast/Toaster.svelte";
    import { getAuth } from "@/stores/auth.svelte";

    let { children }: { children: Snippet } = $props();

    const auth = getAuth();
    // toast.info({ title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: Infinity })
    // toast.success({ title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: Infinity })
    // toast.error({ title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: Infinity })
    // toast.create({ type: 'loading', title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: Infinity })
    // toast.warning({ title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: Infinity })
    // setInterval(() =>
    // toast.info({ title: "Does this look good?", description: "See for yourself, colors and all", dismiss: "See", duration: 3500 })
    // toast.promise(new Promise<void>(resolve => resolve()), {})
    // , 1000)
</script>

{#snippet action(t: ToastParams)}
    See
{/snippet}

{#if !auth.bootstrapped}
    <div class="min-h-screen grid place-items-center">
        <p class="text-sm text-on-surface-variant">Loading…</p>
    </div>
{:else}
    {@render children()}
    <Toaster position="bottom-right" />
{/if}
