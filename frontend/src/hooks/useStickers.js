import { useMemo, useRef, useState } from "react";

const nonce = () => Math.floor(Math.random() * 2147483646) + 1;
const MAX_HISTORY = 100;

/**
 * Stickers of one board with undo/redo.
 * The Map and the stickers in it are immutable, so a snapshot is just a reference.
 */
export default function useStickers(initial) {
    const [stickers, setStickers] = useState(
        () => new Map(initial.map((s) => [s.id, s])),
    );
    const ref = useRef(stickers);

    const store = useMemo(() => {
        let undo = [];
        let redo = [];
        let before = null;
        let onChange = () => {};

        const write = (next) => {
            ref.current = next;
            setStickers(next);
        };
        /** patches: [[id, fields]]; every change gets a new version, as the server expects */
        const patch = (patches) => {
            const next = new Map(ref.current);
            for (const [id, fields] of patches) {
                const old = next.get(id);
                next.set(id, {
                    ...old,
                    ...fields,
                    id,
                    version: (old?.version ?? 0) + 1,
                    versionNonce: nonce(),
                    updated: Date.now(),
                });
            }
            write(next);
            onChange();
        };
        /** Everything between begin and end becomes one undo step */
        const begin = () => {
            before ??= ref.current;
        };
        const end = () => {
            if (!before) return;
            const ids = [...ref.current.keys()].filter(
                (id) => ref.current.get(id) !== before.get(id),
            );
            if (ids.length) {
                undo = [...undo, { ids, state: before }].slice(-MAX_HISTORY);
                redo = [];
            }
            before = null;
        };
        const travel = (from, to) => {
            end();
            const step = from.pop();
            if (!step) return;
            to.push({ ids: step.ids, state: ref.current });
            patch(
                step.ids.map((id) => [
                    id,
                    step.state.get(id) ?? { isDeleted: true },
                ]),
            );
        };

        return {
            listen: (callback) => {
                onChange = callback;
            },
            get: (id) => ref.current.get(id),
            live: () => [...ref.current.values()].filter((s) => !s.isDeleted),
            begin,
            end,
            patch,
            commit: (patches) => {
                end();
                begin();
                patch(patches);
                end();
            },
            undo: () => travel(undo, redo),
            redo: () => travel(redo, undo),
            scene: {
                elements: () => [...ref.current.values()],
                files: () => ({}),
                // Same rule as Scene::mergeFromBrowser: higher version, then lower nonce
                receive: (remote) => {
                    const next = new Map(ref.current);
                    for (const s of remote) {
                        const local = next.get(s.id);
                        if (
                            !local ||
                            s.version > local.version ||
                            (s.version === local.version &&
                                s.versionNonce < local.versionNonce)
                        )
                            next.set(s.id, s);
                    }
                    write(next);
                },
            },
        };
    }, []);

    return [stickers, store];
}
