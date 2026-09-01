<script lang="ts">
    interface Props {
        title: string;
        subtitle: string;
        divider?: boolean;
    }

    const { title, subtitle, divider = true }: Props = $props();
</script>

<header class="mb-10 {divider ? 'border-b border-outline-variant pb-8' : ''}">
    <h1 class="font-display text-5xl font-extrabold tracking-[-0.03em] leading-[1.05] text-primary mb-4">
        {title}
    </h1>
    <p class="text-base font-normal leading-[1.55] text-fg">{subtitle}</p>
</header>
