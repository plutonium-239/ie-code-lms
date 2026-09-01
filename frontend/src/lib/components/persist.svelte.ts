/**
 * A svelte action that can be `use`d on any native HTML input/textarea elements, to persist its value to session
 * storage for retaining form data on reload/navigation.
 *
 * @param node The HTML element
 * @param key The key used for persistence
 */
export function persist(
    node: HTMLInputElement | HTMLTextAreaElement,
    key: string | undefined,
): { destroy: () => void } {
    if (!key) return { destroy: () => {} };

    // Defer until Svelte finishes DOM attachment and initial binding effects
    queueMicrotask(() => {
        const saved = sessionStorage.getItem(key);
        if (saved !== null) {
            if (node instanceof HTMLTextAreaElement) node.defaultValue = saved;
            node.value = saved;
            // Dispatch input event so Svelte's bind:value in parent picks up the initial value
            node.dispatchEvent(new Event("input", { bubbles: true }));
        }
    });

    function handleInput() {
        if (!key) {
            console.error("persist action used without providing a key");
            return;
        }
        sessionStorage.setItem(key, node.value);
    }

    node.addEventListener("input", handleInput);

    return {
        destroy() {
            node.removeEventListener("input", handleInput);
        },
    };
}
