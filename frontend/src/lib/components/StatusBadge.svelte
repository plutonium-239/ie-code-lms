<script lang="ts">
    const STATUSES = ["completed", "in-progress", "overdue", "pending"] as const;
    type Status = (typeof STATUSES)[number];

    interface Props {
        status: Status;
        label?: string;
    }

    const { status, label }: Props = $props();

    const DISPLAY: Record<Status, string> = {
        completed: "Completed",
        "in-progress": "In Progress",
        overdue: "Overdue",
        pending: "Pending",
    };

    const styles: Record<Status, string> = {
        completed: "bg-success-container text-on-success-container",
        "in-progress": "bg-primary-container text-on-primary-container",
        overdue: "bg-error-container text-on-error-container",
        pending: "bg-secondary-container text-on-secondary-container",
    };
</script>

<span
    class="inline-flex items-center w-fit text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap {styles[
        status
    ]}"
    data-status={status}
>
    {label ?? DISPLAY[status]}
</span>
