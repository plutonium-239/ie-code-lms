<!-- 
	@component A consistently styled button.

	When `href` is provided, renders an `<a>` with the same button styling. Otherwise renders a `<button>`.

	`onclick`, `disabled` come from `HTMLButtonAttributes`
-->
<script lang="ts">
    import type { Snippet } from "svelte";
    import type { ClassValue, HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";

    type Variant = "primary" | "secondary" | "ghost";

    type Props = (HTMLAnchorAttributes & HTMLButtonAttributes) & {
        variant?: Variant;
        href?: string;
        children: Snippet;
        class?: ClassValue;
    };

    const {
        variant = "primary",
        href,
        disabled = false,
        children,
        class: extraClasses,
        ...restAttrs
    }: Props = $props();

    const base =
        "inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-bold leading-6 border border-transparent rounded-xs cursor-pointer transition-[filter,background-color,color] duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed no-underline";

    const variants: Record<Variant, string> = $derived({
        primary: `bg-primary text-on-primary ${disabled ? "brightness-92" : "hover:brightness-92"}`,
        secondary: `bg-transparent text-secondary border-secondary ${disabled ? "opacity-30 hover:bg-secondary/4" : "hover:bg-secondary/8"}`,
        ghost: `bg-transparent text-fg border-transparent ${disabled ? "opacity-30 hover:bg-fg/3" : "hover:bg-fg/6"}`,
    });

    const cls = $derived(`${base} ${variants[variant]} ${extraClasses}`);
</script>

{#if href}
    <a class={cls} {href} {...restAttrs}>
        {@render children()}
    </a>
{:else}
    <button class={cls} {disabled} {...restAttrs}>
        {@render children()}
    </button>
{/if}
