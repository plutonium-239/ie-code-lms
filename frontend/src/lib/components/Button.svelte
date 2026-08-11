<script lang="ts">
	import type { Snippet } from 'svelte'
    import type { ClassValue, HTMLButtonAttributes } from 'svelte/elements';

	type Variant = 'primary' | 'secondary' | 'ghost'

	interface Props extends HTMLButtonAttributes {
		variant?: Variant
		type?: 'button' | 'submit' | 'reset'
		disabled?: boolean
		onclick?: () => void
		children: Snippet
		class?: ClassValue
	}

	const {
		variant = 'primary',
		type = 'button',
		disabled = false,
		onclick,
		children,
		class: extraClasses,
		...restAttrs
	}: Props = $props()

	const base =
		'inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-bold leading-6 border border-transparent rounded-xs cursor-pointer transition-[filter,background-color,color] duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed'

	const variants: Record<Variant, string> = $derived({
		primary: `bg-primary text-on-primary ${disabled ? "brightness-92" : "hover:brightness-92"}`,
		secondary: `bg-transparent text-secondary border-secondary ${disabled ? "hover:bg-secondary/4" : "hover:bg-secondary/8"}`,
		ghost: `bg-transparent text-fg border-transparent ${disabled ? "hover:bg-fg/3" : "hover:bg-fg/6"}`,
	})

	const cls = $derived(`${base} ${variants[variant]} ${extraClasses}`)
</script>

<button class={cls} {type} {disabled} {onclick} {...restAttrs}>
	{@render children()}
</button>
