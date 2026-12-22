/** path: /b/<key> to edit, /v/<key> to view */
export async function boardRequest(path, options = {}) {
    const response = await fetch(`/api${path}`, {
        ...options,
        headers: options.body
            ? { "Content-Type": "application/json" }
            : undefined,
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.error || `HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return data;
}
