<script module lang="ts">
    import type { Snippet } from "svelte";

    export interface SegCtx<T extends string = string> {
        value: T;
        disabled: boolean;
        select: (v: T) => void;
    }
    export const segCtxKey = Symbol();
    export type { Snippet };
</script>

<script lang="ts" generics="T extends string">
    import { setContext } from "svelte";

    interface Props {
        value: T;
        ariaLabel?: string;
        disabled?: boolean;
        children: Snippet;
    }

    let { value = $bindable(), ariaLabel, disabled = false, children }: Props = $props();

    setContext<SegCtx<T>>(segCtxKey, {
        get value() {
            return value;
        },
        get disabled() {
            return disabled;
        },
        select(v: T) {
            value = v;
        },
    });
</script>

<div
    class="inline-flex rounded-lg overflow-clip divide-x divide-bg bg-surface-variant"
    role="radiogroup"
    aria-label={ariaLabel}
    aria-disabled={disabled}
>
    {@render children()}
</div>
