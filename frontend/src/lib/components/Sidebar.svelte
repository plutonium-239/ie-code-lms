<script lang="ts">
    import {
        BadgeQuestionMark,
        Book,
        ChartNetwork,
        ChartSpline,
        ChevronLeft,
        ChevronsLeft,
        ChevronsUp,
        GraduationCap,
        LayoutDashboard,
        Loader,
        Scroll,
        SquareCheckBig,
        Tags,
        Users,
        type LucideIcon,
    } from "@lucide/svelte";

    import Avatar from "@/lib/components/Avatar.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { getAuth } from "@/stores/auth.svelte";
    import { p, route, isActiveLink } from "@/stores/router";
    import { signOut } from "@/stores/session";

    import SlidingDisplay from "./SlidingDisplay.svelte";
    import Tooltip from "./Tooltip.svelte";

    type NavLink = { label: string; href: string; svg: LucideIcon };

    let { variant }: { variant: "trainee" | "manage" } = $props();

    const auth = getAuth();
    const ctx = getProcessContext();
    const process = $derived(ctx.process());
    let userMenuOpen = $state(false);
    let windowWidth = $state(0);

    let sidebarOpen = $derived.by(() => {
        const raw = localStorage.getItem("sidebar-open");
        const sidebarPref = raw === null ? null : JSON.parse(raw) === true;
        return sidebarPref ?? windowWidth > 800;
    });
    let sidebarHovered = $state(false);
    $effect(() => {
        localStorage.setItem("sidebar-open", JSON.stringify(sidebarOpen));
    });

    // Resolved process code from context or route param, used to build nav hrefs
    const processCode = $derived(process?.code ?? route.params.processCode ?? "");

    // Dashboard href differs per variant (trainee vs manage namespaces)
    const dashboardHref = $derived(
        variant === "trainee"
            ? p("/process/:processCode/dashboard", { params: { processCode } })
            : p("/manage/process/:processCode/dashboard", { params: { processCode } }),
    );

    const ariaLabel = $derived(variant === "trainee" ? "Trainee navigation" : "Trainer navigation");

    const navLinks = $derived.by(() => {
        const TraineeNavLinks: Record<string, NavLink[]> = {
            Trainee: [
                {
                    label: "Dashboard",
                    href: p("/process/:processCode/dashboard", { params: { processCode } }),
                    svg: LayoutDashboard,
                },
                {
                    label: "Courses",
                    href: p("/process/:processCode/courses", { params: { processCode } }),
                    svg: GraduationCap,
                },
                {
                    label: "My Assignments",
                    href: p("/process/:processCode/assignments", { params: { processCode } }),
                    svg: SquareCheckBig,
                },
            ],
        };

        const AdminNavLinks: Record<string, NavLink[]> = {
            Manage: [
                {
                    label: "Dashboard",
                    href: p("/manage/process/:processCode/dashboard", { params: { processCode } }),
                    svg: LayoutDashboard,
                },
                {
                    label: "Analytics",
                    href: p("/manage/process/:processCode/analytics", { params: { processCode } }),
                    // svg: ChartNetwork, // ChartColumn
                    svg: ChartSpline,
                },
                {
                    label: "Users",
                    href: p("/manage/process/:processCode/users", { params: { processCode } }),
                    svg: Users,
                },
                { label: "Tags", href: p("/manage/process/:processCode/tags", { params: { processCode } }), svg: Tags },
            ],
            Create: [
                {
                    label: "Content Library",
                    href: p("/manage/process/:processCode/content", { params: { processCode } }),
                    svg: Book,
                },
                {
                    label: "Question Bank",
                    href: p("/manage/process/:processCode/questions", { params: { processCode } }),
                    svg: BadgeQuestionMark,
                },
                {
                    label: "Tasks",
                    href: p("/manage/process/:processCode/tasks", { params: { processCode } }),
                    svg: Scroll,
                },
                {
                    label: "Course Builder",
                    href: p("/manage/process/:processCode/course-builder", { params: { processCode } }),
                    svg: GraduationCap,
                },
                {
                    label: "Assign Work",
                    href: p("/manage/process/:processCode/assign", { params: { processCode } }),
                    svg: SquareCheckBig,
                },
            ],
        };
        return variant === "trainee" ? TraineeNavLinks : AdminNavLinks;
    });
</script>

<svelte:window bind:innerWidth={windowWidth} />

{#snippet sidebarAside(collapsed: boolean)}
    {@const hidden = collapsed ? "opacity-0" : ""}
    <!-- Only expanded states may clear the hover flag: when the overlay grows over the pointer it fires a spurious
         pointerleave on the rail, which would loop expand/collapse forever (same topology as the old peek strip) -->
    <aside
        class="shrink-0 bg-surface h-screen flex flex-col border-r border-outline-variant overflow-clip {collapsed
            ? 'w-14 rail'
            : 'w-[max(250px,20vh)]'}"
        onpointerenter={() => (sidebarHovered = true)}
        onpointerleave={!collapsed ? () => (sidebarHovered = false) : undefined}
    >
        <!-- Product name -->
        <div class="{collapsed ? 'px-1' : 'px-5'} py-5 border-b border-outline-variant relative">
            <a href={dashboardHref} class="font-display text-2xl font-bold tracking-tight text-primary"> LMS </a>

            <div class="absolute -bottom-4 {collapsed ? 'left-1/2 -translate-x-1/2' : 'right-0'}">
                <!-- this button can be used to collapse an expanded sidebar and also set it to expanded when the sidebar is hover-expanded (sidebarOpen = false && sidebarHovered = true) -->
                <Tooltip tooltipText={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"} position="right">
                    <button
                        class="p-1 pl-1.5 bg-surface hover:bg-surface-bright rounded-xs cursor-pointer"
                        onclick={() => {
                            sidebarHovered = false;
                            sidebarOpen = !sidebarOpen;
                        }}
                    >
                        <ChevronsLeft class={sidebarOpen ? "" : "rotate-180"} size={24} />
                    </button>
                </Tooltip>
            </div>
        </div>

        <!-- Current process block -->
        {#if process}
            <div class="{collapsed ? 'px-0' : 'px-4'} py-4 border-b border-outline-variant">
                <div class="flex items-center gap-3 min-h-11 {collapsed ? 'pl-2 pr-2' : ''}">
                    {#if process.profilePicture}
                        <img src={process.profilePicture} alt="" class="w-10 h-10 rounded-md object-cover shrink-0" />
                    {:else}
                        <div
                            class="w-10 h-10 bg-surface-container-high text-on-surface grid place-items-center font-bold text-base rounded-md shrink-0"
                        >
                            {process.name.slice(0, 2).toUpperCase()}
                        </div>
                    {/if}
                    <div class="min-w-0 flex-1 {collapsed ? 'hidden' : ''}">
                        <p class="text-lg font-bold text-fg truncate">{process.name}</p>
                        <p class="text-xs text-on-surface-variant">
                            {process.status}
                        </p>
                    </div>
                </div>
                <a
                    href={p("/processes")}
                    class="mt-3 p-1 rounded-sm block text-center w-full text-sm text-on-surface-variant bg-surface-container hover:bg-primary-container hover:text-on-primary-container transition whitespace-nowrap {hidden}"
                >
                    Switch Process
                </a>
            </div>
        {/if}

        <!-- Navigation -->
        <nav class="flex-1 py-3 overflow-y-auto" aria-label={ariaLabel}>
            {#each Object.entries(navLinks) as [section, links] (section)}
                <!-- <div class="relative flex py-5 items-center"> -->
                <div
                    class="{!collapsed &&
                        'px-5'} pt-2 pb-1 relative flex items-center text-sm font-bold uppercase tracking-[0.08em] text-on-surface-variant"
                >
                    <div class="grow border-t"></div>
                    <span class="shrink {collapsed ? 'mx-1' : 'mx-4'}">{collapsed ? section.slice(0, 1) : section}</span
                    >
                    <div class="grow border-t"></div>
                    <!-- </div> -->
                </div>
                {#each links as link (link.label)}
                    {@const Icon = link.svg}
                    <a
                        href={link.href}
                        {@attach isActiveLink({ startsWith: true })}
                        class="flex items-center gap-3 px-5 py-2.5 text-base font-normal leading-[1.43] text-fg no-underline transition-colors border-l-3 border-l-transparent hover:bg-primary-container/50 hover:text-on-surface [&.is-active]:bg-primary/20 [&.is-active]:border-l-primary [&.is-active]:text-primary [&.is-active]:font-semibold in-[.rail]:justify-center"
                    >
                        <Icon size="20" class="shrink-0" />
                        <!-- Label stays in the layout when collapsed (keeps row height identical to the expanded sidebar), just clipped out;
                             -ml-3 cancels the gap so justify-center centers the icon exactly -->
                        <span
                            class="shrink-0 whitespace-nowrap {collapsed
                                ? 'max-w-0 overflow-clip opacity-0 -ml-3'
                                : ''}">{link.label}</span
                        >
                    </a>
                {/each}
            {/each}
        </nav>

        <!-- User block -->
        <div class="{collapsed ? 'px-0' : 'px-3'} py-4 border-t border-outline-variant">
            <SlidingDisplay expanded={userMenuOpen} orientation="vertical">
                <div class="rounded-md py-2">
                    <button
                        class="w-full text-left px-3 py-2 text-base rounded-t-md bg-error-container text-on-error-container hover:bg-error hover:text-on-error cursor-pointer"
                        onclick={signOut}
                    >
                        Sign out
                    </button>
                    <button
                        class="w-full text-left px-3 py-2 text-base rounded-b-md bg-tertiary text-on-tertiary hover:bg-tertiary-container hover:text-on-tertiary-container cursor-pointer"
                        onclick={() => (userMenuOpen = false)}
                    >
                        Profile
                    </button>
                </div>
            </SlidingDisplay>
            <button
                class="flex items-center gap-2.5 w-full {collapsed
                    ? 'pl-2.5'
                    : 'px-2'} py-1.5 min-h-13 rounded-md hover:bg-surface-container cursor-pointer transition-colors"
                onclick={() => {
                    userMenuOpen = !userMenuOpen;
                }}
            >
                <Avatar name={auth.user?.name ?? "User"} />
                <div class="min-w-0 flex-1 text-left {collapsed ? 'hidden' : ''}">
                    <p class="text-base font-semibold text-fg truncate">{auth.user?.name}</p>
                    <p class="text-xs text-on-surface-variant truncate">{auth.user?.empId}</p>
                </div>
                <ChevronsUp size="18" class="{hidden} {userMenuOpen ? 'rotate-180' : ''}" />
            </button>
        </div>
    </aside>
{/snippet}

<!-- : In-flow sidebar, morphs between pinned and icon-rail widths so every row stays aligned with the expanded version -->
{@render sidebarAside(!sidebarOpen)}

<!-- : Hover overlay, always out of flow so expanding it never reflows the main content -->
<SlidingDisplay
    expanded={!sidebarOpen && sidebarHovered}
    orientation="horizontal"
    classOuter="absolute top-0 left-0 z-40"
>
    {@render sidebarAside(false)}
</SlidingDisplay>
