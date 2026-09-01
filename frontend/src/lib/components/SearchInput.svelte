<script lang="ts">
    interface Props {
        value: string;
        placeholder?: string;
        ariaLabel?: string;
        id?: string;
        oninput?: (value: string) => void;
    }

    const { value, placeholder, ariaLabel, id, oninput }: Props = $props();

    function handleInput(event: Event) {
        const target = event.target as HTMLInputElement;
        oninput?.(target.value);
    }
</script>

<input
    class="w-[280px] h-9 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 pl-9.5 pr-3.5 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2716%27%20height=%2716%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23bec9c8%27%20stroke-width=%271.6%27%3E%3Ccircle%20cx=%2711%27%20cy=%2711%27%20r=%278%27/%3E%3Cpath%20d=%27m21%2021-4.3-4.3%27/%3E%3C/svg%3E')] bg-no-repeat bg-[position:12px_center]"
    type="search"
    {id}
    {placeholder}
    aria-label={ariaLabel}
    {value}
    oninput={handleInput}
/>
