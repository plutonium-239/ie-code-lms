<script lang="ts" generics="T extends ZodMiniType">
	import type { ZodMiniType } from "zod/mini";
	import { z as zMini } from "zod/mini";

	interface Props {
		value: string;
		type?: "text" | "password" | "email" | "number";
		placeholder?: string;
		id?: string;
		label?: string;
		autocomplete?: HTMLInputElement["autocomplete"];
		required?: boolean;
		disabled?: boolean;
		uppercase?: boolean;
		schema?: T;
		invalid?: boolean;
		oninput?: (value: string) => void;
	}

	let {
		value = $bindable(),
		type = "text",
		placeholder,
		id,
		label,
		autocomplete,
		required = false,
		disabled = false,
		uppercase = false,
		schema,
		invalid = $bindable(false),
		oninput,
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
<input
	class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed transition-[border-color,box-shadow] duration-100 {uppercase
		? 'uppercase tracking-wide'
		: ''} {invalid
		? 'border-error focus:outline-error focus:border-error'
		: ''}"
	{id}
	{type}
	{placeholder}
	{autocomplete}
	{required}
	{disabled}
	{value}
	aria-invalid={invalid || undefined}
	data-invalid={invalid || undefined}
	onfocus={() => (touched = true)}
	oninput={handleInput}
/>
{#if touched && error}
	<p class="text-xs text-error mt-1.5">{error}</p>
{/if}