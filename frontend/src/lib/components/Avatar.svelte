<script lang="ts">
    interface Props {
        name: string;
    }

    const { name }: Props = $props();

    const initials = $derived(
        name
            .split(" ")
            .map(part => part[0])
            .slice(0, 2)
            .join("")
            .toUpperCase(),
    );
</script>

<div
    class="w-9 h-9 bg-primary text-on-primary grid place-items-center font-bold text-sm rounded-md shrink-0"
    aria-label="User avatar for {name}"
>
    {initials}
</div>
