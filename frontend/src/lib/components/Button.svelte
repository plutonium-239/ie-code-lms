<script lang="ts">
	import type { Snippet } from 'svelte'

	type Variant = 'primary' | 'secondary' | 'ghost'

	interface Props {
		variant?: Variant
		type?: 'button' | 'submit' | 'reset'
		disabled?: boolean
		onclick?: () => void
		children: Snippet
	}

	const {
		variant = 'primary',
		type = 'button',
		disabled = false,
		onclick,
		children,
	}: Props = $props()

	const base =
		'inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-bold leading-6 border border-transparent rounded-md cursor-pointer transition-[filter,background-color,color] duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed'

	const variants: Record<Variant, string> = {
		primary: 'bg-primary text-on-primary hover:brightness-92',
		secondary: 'bg-transparent text-secondary border-secondary hover:bg-secondary/8',
		ghost: 'bg-transparent text-fg border-transparent hover:bg-fg/6',
	}

	const cls = $derived(`${base} ${variants[variant]}`)
</script>

<button class={cls} {type} {disabled} {onclick}>
	{@render children()}
</button>
