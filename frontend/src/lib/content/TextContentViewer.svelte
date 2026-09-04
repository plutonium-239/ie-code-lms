<script module lang="ts">
    // Extensions rendered by TextContentViewer instead of a generic iframe.
    const TEXT_EXTENSIONS = new Set(["txt", "md", "markdown"]);

    export function isTextFile(s3Key: string | null | undefined): boolean {
        if (!s3Key) return false;
        const i = s3Key.lastIndexOf(".");
        if (i === -1) return false;
        return TEXT_EXTENSIONS.has(s3Key.slice(i + 1).toLowerCase());
    }
</script>

<script lang="ts">
    import { toast } from "@/lib/toast/toast.svelte";
    import { assetUrl } from "@/utils";

    import SegmentedControl from "../components/SegmentedControl.svelte";
    import SegmentedControlOption from "../components/SegmentedControlOption.svelte";

    interface Props {
        s3Key: string;
        title: string;
    }

    const { s3Key, title }: Props = $props();

    // marked + DOMPurify are loaded from CDN on first rich render so they stay out of the bundle; output is always sanitized since content is user-submitted.
    const MARKED_URL = "https://cdn.jsdelivr.net/npm/marked@18/lib/marked.umd.min.js";
    const DOMPURIFY_URL = "https://cdn.jsdelivr.net/npm/dompurify@3/dist/purify.min.js";

    type MarkedGlobal = { parse(src: string, options?: { breaks?: boolean }): string };
    type DomPurifyGlobal = { sanitize(html: string): string };

    // Rich/plain view state, the fetched raw text, and its sanitized rich rendering
    let textMode = $state<"rich" | "plain">("rich");
    let text = $state<string | null>(null);
    let textFetchFailed = $state(false);
    let richHtml = $state<string | null>(null);

    // Fetch the raw text whenever a different file is opened; view mode resets to rich each time.
    $effect(() => {
        const key = s3Key;
        text = null;
        richHtml = null;
        textFetchFailed = false;
        textMode = "rich";
        const controller = new AbortController();
        fetch(assetUrl(key), { signal: controller.signal })
            .then(async res => {
                if (!res.ok) throw new Error(`Fetch failed with status ${res.status}`);
                text = await res.text();
            })
            .catch(() => {
                textFetchFailed = true;
            });
        return () => controller.abort();
    });

    function loadScript(src: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const el = document.createElement("script");
            el.src = src;
            el.async = true;
            el.onload = () => resolve();
            el.onerror = () => reject(new Error(`Failed to load ${src}`));
            document.head.appendChild(el);
        });
    }

    let markdownLibs: Promise<void> | undefined;
    function ensureMarkdownLibs(): Promise<void> {
        markdownLibs ??= Promise.all([loadScript(MARKED_URL), loadScript(DOMPURIFY_URL)]).then(() => {});
        return markdownLibs;
    }

    // Rich mode re-renders on every toggle back into it; a CDN failure falls back to plain so the content is never lost.
    $effect(() => {
        if (textMode !== "rich" || text === null) return;
        const src = text;
        ensureMarkdownLibs()
            .then(() => {
                const { marked, DOMPurify } = window as unknown as { marked: MarkedGlobal; DOMPurify: DomPurifyGlobal };
                richHtml = DOMPurify.sanitize(marked.parse(src, { breaks: true }));
            })
            .catch(() => {
                textMode = "plain";
                toast.error({ description: "Couldn't load the markdown renderer — showing plain text." });
            });
    });
</script>

<div class="w-full h-full flex flex-col min-w-0">
    <!-- : Toolbar with rich/plain toggle -->
    <div class="flex items-center justify-between gap-4 px-4 py-2 border-b border-outline-variant shrink-0">
        <span class="text-xs font-semibold text-on-surface-variant uppercase tracking-wide truncate">{title}</span>
        <SegmentedControl bind:value={textMode} ariaLabel="Text view mode">
            <SegmentedControlOption value="rich" label="Rich" />
            <SegmentedControlOption value="plain" label="Plain" />
        </SegmentedControl>
    </div>
    {#if textFetchFailed}
        <div class="flex-1 grid place-items-center text-sm text-on-surface-variant">Couldn't load the file.</div>
    {:else if text === null}
        <div class="flex-1 grid place-items-center text-sm text-on-surface-variant">Loading…</div>
    {:else if textMode === "rich"}
        {#if richHtml === null}
            <div class="flex-1 grid place-items-center text-sm text-on-surface-variant">Rendering…</div>
        {:else}
            <!-- : Sanitized markdown output; scoped styles below style the injected HTML -->
            <div
                class="rich-body flex-1 min-w-0 overflow-auto scrollbar-thin px-6 py-4 text-sm leading-relaxed text-fg"
            >
                {@html richHtml}
            </div>
        {/if}
    {:else}
        <pre
            class="flex-1 min-w-0 overflow-auto scrollbar-thin px-6 py-4 text-sm leading-relaxed text-fg whitespace-pre-wrap">{text}</pre>
    {/if}
</div>

<style>
    .rich-body :global(h1),
    .rich-body :global(h2),
    .rich-body :global(h3),
    .rich-body :global(h4),
    .rich-body :global(h5),
    .rich-body :global(h6) {
        font-family: var(--font-display);
        font-weight: 700;
        margin: 1.2em 0 0.5em;
        line-height: 1.3;
    }
    .rich-body :global(h1) {
        font-size: 1.6em;
    }
    .rich-body :global(h2) {
        font-size: 1.35em;
    }
    .rich-body :global(h3) {
        font-size: 1.15em;
    }
    .rich-body :global(h4),
    .rich-body :global(h5),
    .rich-body :global(h6) {
        font-size: 1em;
    }
    .rich-body :global(p) {
        margin: 0.75em 0;
    }
    .rich-body :global(ul),
    .rich-body :global(ol) {
        margin: 0.75em 0;
        padding-left: 1.5em;
        list-style: revert;
    }
    .rich-body :global(li) {
        margin: 0.25em 0;
    }
    .rich-body :global(code) {
        font-family: var(--font-mono);
        font-size: 0.875em;
        background: var(--color-surface-container);
        padding: 0.15em 0.4em;
        border-radius: var(--radius-sm);
    }
    .rich-body :global(pre) {
        background: var(--color-surface-container);
        padding: 0.75em 1em;
        border-radius: var(--radius-md);
        overflow-x: auto;
        margin: 0.75em 0;
    }
    .rich-body :global(pre code) {
        background: none;
        padding: 0;
    }
    .rich-body :global(blockquote) {
        border-left: 3px solid var(--color-outline-variant);
        padding-left: 1em;
        margin: 0.75em 0;
        color: var(--color-on-surface-variant);
    }
    .rich-body :global(a) {
        color: var(--color-primary);
        text-decoration: underline;
    }
    .rich-body :global(hr) {
        border: none;
        border-top: 1px solid var(--color-outline-variant);
        margin: 1.5em 0;
    }
    .rich-body :global(table) {
        border-collapse: collapse;
        margin: 0.75em 0;
    }
    .rich-body :global(th),
    .rich-body :global(td) {
        border: 1px solid var(--color-outline-variant);
        padding: 0.4em 0.75em;
        text-align: left;
    }
    .rich-body :global(th) {
        background: var(--color-surface-container);
        font-weight: 600;
    }
    .rich-body :global(img) {
        max-width: 100%;
        border-radius: var(--radius-md);
    }
</style>
