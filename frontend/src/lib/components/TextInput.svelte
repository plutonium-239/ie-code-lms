<script lang="ts" generics="T extends ZodMiniType">
    import type { LucideIcon } from "@lucide/svelte";
    import { untrack } from "svelte";
    import type { ClassValue, HTMLInputAttributes } from "svelte/elements";
    import type { ZodMiniType } from "zod/mini";
    import { z as zMini } from "zod/mini";

    import { persist } from "./persist.svelte";

    type Props = Omit<HTMLInputAttributes, "oninput"> & {
        value: string;
        label?: string;
        schema?: T;
        invalid?: boolean;
        oninput?: (value: string) => void;
        uppercase?: boolean;
        persistenceKey?: string;
        class?: ClassValue;
        preIcon?: LucideIcon;
    };

    let {
        value = $bindable(),
        id,
        label,
        required = false,
        uppercase = false,
        schema,
        invalid = $bindable(false),
        oninput,
        persistenceKey,
        onfocus,
        class: extraClasses,
        preIcon,
        ...rest
    }: Props = $props();

    // Shown only after the user has interacted with this field, so untouched empty fields don't pre-shout.
    let touched = $state(false);

    // Live validation: re-run on every value change; surface to the parent via the bound `invalid`.
    const error = $derived.by(() => {
        if (!schema) return null;
        const r = schema.safeParse(value);
        if (r.success) return null;
        return r.error.issues[0]?.message ?? "Invalid.";
    });

    // Syncs invalid + forwards the raw string to the optional oninput callback.
    function handleInput(event: Event) {
        const target = event.target as HTMLInputElement;
        const v = uppercase ? target.value.toUpperCase() : target.value;
        value = v;
        const r = schema?.safeParse(v);
        invalid = r ? !r.success : false;
        oninput?.(v);
    }
</script>

{#if label}
    <label for={id} class="block text-sm font-semibold text-on-surface-variant mb-1.5">
        {label}{#if required}<span class="text-error ml-0.5">*</span>{/if}
    </label>
{/if}
<div
    class="flex flex-nowrap gap-4 h-10 text-sm font-body text-on-surface bg-surface-container-lowest border rounded-md py-2.5 px-3 focus:outline-2 disabled:opacity-50 disabled:cursor-not-allowed transition-[border-color,box-shadow] duration-100
{invalid
        ? 'border-error focus:outline-error focus:border-error'
        : 'border-outline-variant focus:border-primary focus:outline-primary'} {extraClasses}"
    onfocus={() => (touched = true)}
    {id}
>
    {#if preIcon}
        {@const Icon = preIcon}
        <Icon size={18} class="shrink-0" />
    {/if}
    <input
        class="outline-none placeholder:text-on-surface-variant {uppercase ? 'uppercase tracking-wide' : ''} grow"
        {value}
        aria-invalid={invalid || undefined}
        oninput={handleInput}
        use:persist={persistenceKey}
        {...rest}
    />
</div>
{#if touched && error}
    <p class="text-xs text-error mt-1.5">{error}</p>
{/if}
