<script lang="ts" generics="V extends string">
    import SlidingDisplay from "./SlidingDisplay.svelte";

    interface Option {
        value: V;
        label: string;
    }

    interface Props {
        options: readonly Option[];
        active: V;
        label: string;
        ariaLabel?: string;
        onselect: (value: V) => void;
    }

    const { options, active, label, ariaLabel, onselect }: Props = $props();

    let expanded = $state(false);

    let activeOption = $derived(options.filter(o => o.value === active)[0]);
</script>

<div class="flex rounded-xs overflow-clip text-sm">
    <button
        class="inline-flex divide-x cursor-pointer text-on-surface divide-bg bg-surface-variant group"
        aria-label={ariaLabel}
        onclick={() => {
            expanded = !expanded;
        }}
    >
        <div class="p-2">
            {label}
        </div>
        <SlidingDisplay expanded={!expanded} orientation="horizontal">
            <div class="p-2 bg-primary text-on-primary font-bold">
                {activeOption.label}
            </div>
        </SlidingDisplay>
        <div class="grid grid-cols-[0fr] overflow-clip {expanded ? '' : 'grid-cols-[1fr]'}"></div>
    </button>

    <SlidingDisplay {expanded} orientation="horizontal" classInner="flex">
        <div class="rounded-xs flex divide-x divide-bg bg-surface-variant" role="group">
            {#each options as option}
                <button
                    class="p-2 leading-none font-body cursor-pointer duration-100 {active === option.value
                        ? 'bg-primary text-on-primary font-bold hover:bg-primary hover:text-on-primary'
                        : 'bg-transparent text-on-surface font-medium hover:bg-surface-container-high hover:text-on-surface'}"
                    type="button"
                    data-value={option.value}
                    onclick={() => onselect(option.value)}
                >
                    {option.label}
                </button>
            {/each}
        </div>
    </SlidingDisplay>
</div>
