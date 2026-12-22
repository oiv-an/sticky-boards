import { useCallback, useEffect, useRef, useState } from "react";
import { boardRequest } from "../utils/boardRequest";
import { startBoardSync } from "../utils/boardSync";

/** Everything both kinds of boards share: syncing, title, keep/delete. `scene` may be null until it is ready, `path` is null on the demo board: nothing is sent to the server. */
export default function useBoardSession(path, board, scene, readOnly) {
    const [info, setInfo] = useState(board);
    const [state, setState] = useState({ status: "ok" });
    const syncRef = useRef(null);

    useEffect(() => {
        if (!scene || !path) return undefined;
        const sync = startBoardSync({
            path,
            readOnly,
            scene,
            board,
            onBoard: setInfo,
            onState: (next) =>
                setState((prev) =>
                    prev.status === next.status && prev.message === next.message
                        ? prev
                        : next,
                ),
        });
        syncRef.current = sync;
        return () => {
            sync.stop();
            syncRef.current = null;
        };
    }, [scene, board, path, readOnly]);

    useEffect(() => {
        document.title = info.title;
    }, [info.title]);

    const markDirty = useCallback(() => syncRef.current?.markDirty(), []);
    const fail = (e) => setState({ status: "offline", message: e.message });

    return {
        path,
        readOnly,
        info,
        state,
        fail,
        markDirty,
        rename: (title) => {
            setInfo((prev) => ({ ...prev, title }));
            syncRef.current?.rename(title);
        },
        keep: () =>
            boardRequest(`${path}/keep`, { method: "POST" })
                .then(setInfo)
                .catch(fail),
        remove: () => {
            if (!window.confirm("Удалить доску навсегда?")) return;
            boardRequest(path, { method: "DELETE" })
                .then(() => setState({ status: "gone" }))
                .catch(fail);
        },
    };
}
