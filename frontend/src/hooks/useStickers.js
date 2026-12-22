import { useMemo, useRef, useState } from "react";

const nonce = () => Math.floor(Math.random() * 2147483646) + 1;
const MAX_HISTORY = 100;
// Not edited by people; same list as Scene::SERVICE_FIELDS
const SERVICE_FIELDS = new Set([
    "id",
    "type",
    "index",
    "version",
    "versionNonce",
    "updated",
    "customData",
]);

const pick = (item, names) =>
    Object.fromEntries(names.map((name) => [name, item[name]]));

/**
 * Stickers (or chart cards) of one board with undo/redo.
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
        // The undo step being recorded: id -> old values of the fields edited here
        let step = null;
        let onChange = () => {};
        // The copy the server has, by id: what differs from it is not saved yet
        const base = new Map(ref.current);

        const changedFields = (s) => {
            const saved = base.get(s.id);
            return Object.keys(s).filter(
                (name) =>
                    !SERVICE_FIELDS.has(name) && s[name] !== saved?.[name],
            );
        };
        const write = (next) => {
            ref.current = next;
            setStickers(next);
        };
        const record = (id, old, fields) => {
            if (!step) return;
            const values = step.get(id) ?? {};
            // Undoing a new sticker deletes it
            if (!old) values.isDeleted = true;
            else
                for (const name of Object.keys(fields)) {
                    if (SERVICE_FIELDS.has(name) || name in values) continue;
                    values[name] =
                        name === "isDeleted" ? !!old.isDeleted : old[name];
                }
            step.set(id, values);
        };
        /** patches: [[id, fields]]; every change gets a new version */
        const patch = (patches) => {
            const next = new Map(ref.current);
            for (const [id, fields] of patches) {
                const old = next.get(id);
                record(id, old, fields);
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
            step ??= new Map();
        };
        const end = () => {
            if (!step) return;
            const edited = [...step].filter(([id, values]) =>
                Object.keys(values).some(
                    (name) => ref.current.get(id)[name] !== values[name],
                ),
            );
            if (edited.length) {
                undo = [...undo, edited].slice(-MAX_HISTORY);
                redo = [];
            }
            step = null;
        };
        // Only the fields of the step go back: edits other people made since then stay
        const travel = (back) => {
            end();
            const patches = (back ? undo : redo).pop();
            if (!patches) return;
            (back ? redo : undo).push(
                patches.map(([id, values]) => [
                    id,
                    pick(ref.current.get(id), Object.keys(values)),
                ]),
            );
            patch(patches);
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
            undo: () => travel(true),
            redo: () => travel(false),
            scene: {
                elements: () => [...ref.current.values()],
                files: () => ({}),
                // The server writes only these fields, see Scene::mergeFromBrowser
                changed: changedFields,
                saved: (elements) => elements.forEach((s) => base.set(s.id, s)),
                // The server copy wins, except for the fields edited here and not saved yet
                receive: (remote) => {
                    const next = new Map(ref.current);
                    for (const s of remote) {
                        const saved = base.get(s.id);
                        if (
                            saved?.version === s.version &&
                            saved.versionNonce === s.versionNonce
                        )
                            continue;
                        const local = next.get(s.id);
                        const names = local ? changedFields(local) : [];
                        base.set(s.id, s);
                        next.set(
                            s.id,
                            names.length
                                ? {
                                      ...s,
                                      ...pick(local, names),
                                      version:
                                          Math.max(s.version, local.version) +
                                          1,
                                      versionNonce: nonce(),
                                      updated: Date.now(),
                                  }
                                : s,
                        );
                    }
                    write(next);
                },
            },
        };
    }, []);

    return [stickers, store];
}
