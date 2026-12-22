import { boardRequest } from "./boardRequest";

const POLL_MS = 1000;
const HIDDEN_POLL_MS = 5000;
const SAVE_DELAY_MS = 300;
const RETRY_MS = 3000;

export const loadBoard = async (path) => {
    const board = await boardRequest(path);
    const files = hasImages(board.elements)
        ? await boardRequest(`${path}/files`)
        : {};
    return { ...board, files };
};

const hasImages = (elements) =>
    elements.some((e) => e.type === "image" && e.fileId && !e.isDeleted);
const stamp = (e) => `${e.version}:${e.versionNonce}`;
/**
 * Keeps the board on screen and the server copy equal.
 * scene.elements(): all elements that can be saved, deleted ones included
 * scene.files(): images used on the board, by file id
 * scene.receive(elements, files): merges the server copy into the screen
 * scene.changed(element), optional: names of the fields edited here, the server writes only them
 * scene.saved(elements), optional: the server has accepted these elements
 * Saving and polling run in one loop, one request at a time, so they never race each other.
 */
export function startBoardSync({
    path,
    scene,
    board,
    readOnly,
    onBoard,
    onState,
}) {
    let revision = board.revision;
    let title = null;
    let dirty = false;
    let busy = false;
    let stopped = false;
    let timer = null;
    let lastPoll = Date.now();
    // Element id -> stamp of the version the server already has
    const known = new Map(board.elements.map((e) => [e.id, stamp(e)]));
    const knownFiles = new Set(Object.keys(board.files));

    const schedule = (delay) => {
        clearTimeout(timer);
        if (!stopped) timer = setTimeout(tick, delay);
    };

    const collect = () => {
        const elements = scene
            .elements()
            .filter((e) => known.get(e.id) !== stamp(e));
        const files = Object.fromEntries(
            Object.entries(scene.files()).filter(([id]) => !knownFiles.has(id)),
        );
        return { elements, files };
    };

    const save = async (keepalive = false) => {
        dirty = false;
        if (readOnly) return;
        const { elements, files } = collect();
        const newTitle = title;
        if (!elements.length && !Object.keys(files).length && newTitle === null)
            return;

        // Excalidraw mutates elements in place, so remember what exactly is being sent
        const sent = elements.map((e) => [e.id, stamp(e)]);
        const body = JSON.stringify({
            elements: scene.changed
                ? elements.map((e) => ({ ...e, changed: scene.changed(e) }))
                : elements,
            files,
            ...(newTitle !== null && { title: newTitle }),
        });
        try {
            const result = await boardRequest(path, {
                method: "POST",
                body,
                keepalive,
            });
            sent.forEach(([id, value]) => known.set(id, value));
            scene.saved?.(elements);
            Object.keys(files).forEach((id) => knownFiles.add(id));
            if (title === newTitle) title = null;
            // Someone else saved in between: keep the old revision, polling will load their changes
            if (result.previousRevision === revision)
                revision = result.revision;
            onBoard(result);
        } catch (error) {
            dirty = true;
            throw error;
        }
    };

    const poll = async () => {
        lastPoll = Date.now();
        const remote = await boardRequest(`${path}?rev=${revision}`);
        if (!remote || stopped) return;

        const missingFiles = remote.elements.some(
            (e) =>
                e.type === "image" &&
                e.fileId &&
                !e.isDeleted &&
                !knownFiles.has(e.fileId),
        );
        let files = {};
        if (missingFiles) {
            files = await boardRequest(`${path}/files`);
            Object.keys(files).forEach((id) => knownFiles.add(id));
        }
        if (stopped) return;

        remote.elements.forEach((e) => known.set(e.id, stamp(e)));
        scene.receive(remote.elements, files);
        revision = remote.revision;
        onBoard(remote);
    };

    async function tick() {
        if (busy || stopped) return;
        busy = true;
        let failed = false;
        try {
            await save();
            if (Date.now() - lastPoll >= POLL_MS - 50) await poll();
            if (!stopped) onState({ status: "ok" });
        } catch (error) {
            failed = true;
            if (error.status === 404) {
                stopped = true;
                onState({ status: "gone" });
            } else if (!stopped) {
                onState({
                    status: error.status === 422 ? "rejected" : "offline",
                    message: error.message,
                });
            }
        } finally {
            busy = false;
            if (failed) schedule(RETRY_MS);
            else if (dirty) schedule(SAVE_DELAY_MS);
            else schedule(document.hidden ? HIDDEN_POLL_MS : POLL_MS);
        }
    }

    const markDirty = () => {
        if (dirty || readOnly) return;
        dirty = true;
        if (!busy) schedule(SAVE_DELAY_MS);
    };

    const onVisibility = () => !busy && schedule(0);
    const onPageHide = () => {
        save(true).catch(() => {});
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    schedule(POLL_MS);

    return {
        markDirty,
        rename: (value) => {
            title = value;
            markDirty();
        },
        stop: () => {
            save(true).catch(() => {});
            stopped = true;
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", onPageHide);
        },
    };
}
