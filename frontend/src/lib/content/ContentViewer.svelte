<script lang="ts">
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { z } from "zod";

    import { assetUrl } from "@/utils";

    import TextContentViewer, { isTextFile } from "./TextContentViewer.svelte";

    type Content = z.infer<typeof ContentSchema>;

    interface Props {
        content: Content;
    }

    const { content }: Props = $props();

    // Office Web Viewer handles docx/pptx/xlsx (and their legacy .doc/.ppt/.xls forms) inline.
    const OFFICE_TYPES = new Set(["Document", "Presentation", "Spreadsheet"]);
    const OFFICE_EXTENSIONS = new Set(["doc", "docx", "ppt", "pptx", "xls", "xlsx"]);

    // Resolve the file extension from the s3 key, lowercased without the dot.
    function extOf(s3Key: string | null | undefined): string | null {
        if (!s3Key) return null;
        const i = s3Key.lastIndexOf(".");
        if (i === -1) return null;
        return s3Key.slice(i + 1).toLowerCase();
    }

    // Office Web Viewer only renders files exposed via a public URL. Build the absolute URL to the asset.
    const officeSrc = $derived.by(() => {
        if (!content.s3Key) return null;
        if (!OFFICE_TYPES.has(content.type) || !OFFICE_EXTENSIONS.has(extOf(content.s3Key) ?? "")) return null;
        const abs = new URL(assetUrl(content.s3Key), window.location.origin).toString();
        return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(abs)}`;
    });
</script>

<!-- Fill available height by default; parent can override via class/style -->
<div class="w-full h-full bg-surface-container-lowest rounded-md overflow-hidden">
    {#if content.type === "Video" && content.s3Key}
        <video controls class="w-full h-full object-contain bg-black" src={assetUrl(content.s3Key)}>
            <track kind="captions" />
        </video>
    {:else if content.type === "Image" && content.s3Key}
        <img src={assetUrl(content.s3Key)} alt={content.title} class="max-w-full max-h-full object-contain" />
    {:else if content.type === "PDF" && content.s3Key}
        <iframe
            title={content.title}
            class="w-full h-full bg-surface-container-lowest border-0"
            src={assetUrl(content.s3Key)}
        ></iframe>
    {:else if content.type === "Embedded Link" && content.url}
        <iframe title={content.title} class="w-full h-full bg-surface-container-lowest border-0" src={content.url}
        ></iframe>
    {:else if content.s3Key && isTextFile(content.s3Key)}
        <TextContentViewer s3Key={content.s3Key} title={content.title} />
    {:else if officeSrc}
        <iframe title={content.title} class="w-full h-full bg-surface-container-lowest border-0" src={officeSrc}
        ></iframe>
    {:else if content.s3Key}
        <iframe
            title={content.title}
            class="w-full h-full bg-surface-container-lowest border-0"
            src={assetUrl(content.s3Key)}
        ></iframe>
    {:else if content.url}
        <iframe title={content.title} class="w-full h-full bg-surface-container-lowest border-0" src={content.url}
        ></iframe>
    {:else}
        <div class="w-full h-full grid place-items-center text-sm text-on-surface-variant">No material attached.</div>
    {/if}
</div>
