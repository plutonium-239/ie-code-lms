<script lang="ts">
    import { Pencil } from "@lucide/svelte";

    import Avatar from "@/lib/components/Avatar.svelte";
    import Button from "@/lib/components/Button.svelte";
    import ProcessForm from "@/lib/process/ProcessForm.svelte";
    import { getAuth, type ProcessRole } from "@/stores/auth.svelte";
    import { getProcessMap, loadProcessMap, type Process } from "@/stores/process.svelte";
    import { p } from "@/stores/router";
    import { signOut } from "@/stores/session";
    import { assetUrl } from "@/utils";

    const auth = getAuth();
    const map = getProcessMap();
    let menuOpen = $state(false);

    // Process form modal state (create vs edit mode)
    let showProcessForm = $state(false);
    let editingProcess = $state<Process | null>(null);

    // Processes loaded from the process map store
    const processes = $derived(Object.values(map.byCode));
    const loading = $derived(map.loading || !map.loaded);
    const loadError = $derived(map.error);

    // Whether the current user has the global "All" permission to create processes
    const canCreateProcess = $derived(auth.user?.permissions?.includes("All") ?? false);

    const canEditProcess = (processId: string) => canCreateProcess || (auth.roles[processId] ?? null) === "Admin";

    // Load the process map on mount
    $effect(() => {
        void loadProcessMap();
    });

    // Build the dashboard href for a process; admins/trainers land on the manage dashboard, others on the trainee one
    function dashboardHref(proc: Process): string {
        const params = { params: { processCode: proc.code } };
        const role = auth.roles[proc.id] ?? null;
        return role === "Admin" || role === "Trainer"
            ? p("/manage/process/:processCode/dashboard", params)
            : p("/process/:processCode/dashboard", params);
    }

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    }

    // Open the process form modal in create mode
    function openCreateForm() {
        editingProcess = null;
        showProcessForm = true;
    }

    // Open the process form modal in edit mode for a specific process
    function openEditForm(process: Process) {
        editingProcess = process;
        showProcessForm = true;
    }
</script>

<div class="min-h-screen">
    <!-- Header bar (no navbar, no sidebar on this page) -->
    <header class="flex items-center justify-between px-8 py-6 border-b border-outline-variant">
        <h1 class="font-display text-xl font-bold tracking-tight text-primary">LMS</h1>
        <div class="relative">
            <button
                class="flex items-center gap-2.5 cursor-pointer hover:opacity-80 transition-opacity"
                onclick={() => (menuOpen = !menuOpen)}
            >
                <Avatar name={auth.user?.name ?? "User"} />
                <span class="text-sm font-semibold text-fg">{auth.user?.name}</span>
            </button>
            {#if menuOpen}
                <div
                    class="absolute right-0 top-12 z-10 w-64 bg-surface-container-high border border-outline-variant rounded-md py-2"
                >
                    <div class="px-4 py-2 border-b border-outline-variant">
                        <p class="text-sm font-semibold text-fg">{auth.user?.name}</p>
                        <p class="text-xs text-on-surface-variant">{auth.user?.email}</p>
                    </div>
                    <button
                        class="w-full text-left px-4 py-2 text-sm text-fg hover:bg-surface-container-highest cursor-pointer"
                        onclick={() => (menuOpen = false)}
                    >
                        Profile
                    </button>
                    <button
                        class="w-full text-left px-4 py-2 text-sm text-error hover:bg-surface-container-highest cursor-pointer"
                        onclick={signOut}
                    >
                        Sign out
                    </button>
                </div>
            {/if}
        </div>
    </header>

    <div class="px-8 py-10">
        <!-- Welcome + summary -->
        <div class="flex items-start justify-between mb-10">
            <div>
                <h2 class="font-display text-2xl font-extrabold tracking-tight text-fg mb-2">
                    Welcome back, {auth.user?.name?.split(" ")[0] ?? "there"}
                </h2>
                <p class="text-sm text-on-surface-variant max-w-xl leading-relaxed">
                    {#if canCreateProcess}
                        Create new training programs or continue managing existing ones.
                    {:else}
                        Choose a program to continue your training.
                    {/if}
                </p>
            </div>
            {#if canCreateProcess}
                <Button onclick={openCreateForm}>Create Process</Button>
            {/if}
        </div>

        <!-- Summary tiles -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
            <div class="bg-surface-container rounded-md p-5">
                <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Processes</p>
                <p class="font-display text-2xl font-bold text-fg">{loading ? "—" : processes.length}</p>
            </div>
            <div class="bg-surface-container rounded-md p-5">
                <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Access</p>
                <p class="font-display text-2xl font-bold text-fg">
                    {#if canCreateProcess}Admin{:else if Object.values(auth.roles).some(r => r === "Trainer")}Trainer{:else}Trainee{/if}
                </p>
            </div>
            <div class="bg-surface-container rounded-md p-5">
                <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Flow</p>
                <p class="font-display text-2xl font-bold text-fg">
                    {canCreateProcess || Object.values(auth.roles).some(r => r === "Trainer")
                        ? "Create or continue"
                        : "Join and learn"}
                </p>
            </div>
        </div>

        <!-- Process list -->
        {#if loading}
            <div class="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                {#each Array(4) as _}
                    <div class="bg-surface-container rounded-md p-6 animate-pulse">
                        <div class="h-32 bg-surface-container-high rounded-md mb-4"></div>
                        <div class="h-4 bg-surface-container-high rounded w-3/4 mb-2"></div>
                        <div class="h-3 bg-surface-container-high rounded w-1/2 mb-4"></div>
                        <div class="h-3 bg-surface-container-high rounded w-full"></div>
                    </div>
                {/each}
            </div>
        {:else if loadError}
            <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
                {loadError}
            </div>
        {:else if processes.length === 0}
            <div class="bg-surface-container rounded-md p-10 text-center">
                <p class="text-sm text-on-surface-variant">
                    {#if canCreateProcess}
                        No processes yet. Create your first training program to get started.
                    {:else}
                        No processes have been assigned to you yet. Please contact your administrator.
                    {/if}
                </p>
            </div>
        {:else}
            <div class="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                {#each processes as proc}
                    <div
                        class="group relative overflow-hidden rounded-md border border-outline-variant hover:border-primary transition-colors min-h-[280px] bg-surface cursor-pointer"
                    >
                        <a
                            href={dashboardHref(proc)}
                            aria-label="Open {proc.name}"
                            class="absolute inset-0 z-20 block no-underline"
                        >
                        </a>
                        {#if proc.bannerImage}
                            <div
                                class="absolute inset-0 bg-cover bg-center"
                                style="background-image: url({assetUrl(proc.bannerImage)})"
                            ></div>
                        {/if}
                        <div
                            class="absolute inset-0 bg-gradient-to-b from-transparent via-surface/20 to-surface/70"
                        ></div>

                        <div class="relative z-10 flex flex-col justify-between h-full p-5">
                            <div class="flex items-start justify-between gap-3">
                                <div class="flex items-center gap-2.5">
                                    {#if proc.profilePicture}
                                        <img
                                            src={assetUrl(proc.profilePicture)}
                                            alt=""
                                            class="w-9 h-9 rounded-md object-cover shrink-0 border border-outline-variant"
                                        />
                                    {:else}
                                        <div
                                            class="w-9 h-9 bg-primary text-on-primary grid place-items-center font-bold text-sm rounded-md shrink-0"
                                        >
                                            {proc.name.slice(0, 2).toUpperCase()}
                                        </div>
                                    {/if}
                                    <span
                                        class="font-display text-lg font-bold text-fg leading-snug text-shadow-surface text-shadow-lg"
                                    >
                                        {proc.name}
                                    </span>
                                </div>

                                {#if canEditProcess(proc.id)}
                                    <button
                                        type="button"
                                        class="relative z-10 p-1.5 bg-surface/90 text-fg border border-outline-variant rounded-md hover:text-primary hover:border-primary transition-colors cursor-pointer"
                                        onclick={(e: Event) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            openEditForm(proc);
                                        }}
                                        aria-label="Edit {proc.name}"
                                    >
                                        <Pencil size={16} />
                                    </button>
                                {/if}
                            </div>

                            <div class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
                                <p class="text-sm text-fg leading-relaxed line-clamp-2 self-start">
                                    {proc.description ?? "No description provided."}
                                </p>
                                <span class="font-mono text-xs text-on-surface-variant justify-self-end"
                                    >{proc.code}</span
                                >

                                {#if proc.lineOfBusiness && proc.lineOfBusiness.length > 0}
                                    <div class="col-start-2 flex flex-wrap justify-end gap-1.5 self-start">
                                        {#each proc.lineOfBusiness.slice(0, 3) as lob}
                                            <span
                                                class="text-xs font-medium px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant"
                                            >
                                                {lob}
                                            </span>
                                        {/each}
                                        {#if proc.lineOfBusiness.length > 3}
                                            <span
                                                class="text-xs font-medium px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant"
                                            >
                                                +{proc.lineOfBusiness.length - 3} more
                                            </span>
                                        {/if}
                                    </div>
                                {/if}

                                <p class="col-span-2 text-xs text-on-surface-variant">
                                    Created {formatDate(proc.createdAt)}
                                </p>
                            </div>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>

    {#if showProcessForm}
        <ProcessForm
            mode={editingProcess ? "edit" : "create"}
            process={editingProcess ?? undefined}
            onClose={() => {
                showProcessForm = false;
                editingProcess = null;
            }}
            onSaved={async () => {
                await loadProcessMap(true);
            }}
        />
    {/if}
</div>
