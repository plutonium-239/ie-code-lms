<script lang="ts" generics="T extends string">
    import { getContext } from "svelte";

    import { segCtxKey, type SegCtx } from "./SegmentedControl.svelte";

    interface Props {
        value: T;
        label: string;
    }

    let { value, label }: Props = $props();
    const ctx = getContext<SegCtx<T>>(segCtxKey)!;
    const selected = $derived(ctx.value === value);
</script>

<button
    class="h-10 px-4 text-sm font-semibold leading-none font-body cursor-pointer transition-[background-color,color] duration-100 {selected
        ? 'bg-primary text-on-primary hover:bg-primary hover:text-on-primary'
        : 'bg-transparent text-on-surface hover:bg-surface-container-high hover:text-on-surface'} disabled:opacity-50 disabled:cursor-not-allowed"
    type="button"
    role="radio"
    aria-checked={selected}
    disabled={ctx.disabled}
    onclick={() => ctx.select(value)}
>
    {label}
</button>
