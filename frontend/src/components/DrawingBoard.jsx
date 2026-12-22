import { useEffect, useMemo, useRef, useState } from "react";
import {
    CaptureUpdateAction,
    Excalidraw,
    MainMenu,
    reconcileElements,
    restoreElements,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import useBoardSession from "../hooks/useBoardSession";
import { Gone, KeepBanner, Status, Title, TitleAndStatus } from "./BoardChrome";
import { useShare } from "./ShareButtons";

// Types the server accepts, see Scene::TYPES
const TYPES = new Set([
    "rectangle",
    "ellipse",
    "diamond",
    "text",
    "arrow",
    "line",
    "freedraw",
    "image",
    "frame",
    "embeddable",
]);

const isSendable = (e) =>
    TYPES.has(e.type) && [e.x, e.y, e.width, e.height].every(Number.isFinite);

const restore = (elements) =>
    restoreElements(elements, null, {
        refreshDimensions: true,
        repairBindings: true,
    });

const fit = (api) => {
    const elements = api.getSceneElements();
    if (elements.length)
        api.scrollToContent(elements, { fitToContent: true, animate: false });
};

const createScene = (api) => ({
    elements: () => api.getSceneElementsIncludingDeleted().filter(isSendable),
    files: () => {
        const all = api.getFiles();
        const used = api
            .getSceneElements()
            .filter((e) => e.type === "image" && e.fileId && all[e.fileId]);
        return Object.fromEntries(used.map((e) => [e.fileId, all[e.fileId]]));
    },
    receive: (elements, files) => {
        const wasEmpty = api.getSceneElements().length === 0;
        api.addFiles(Object.values(files));
        api.updateScene({
            elements: reconcileElements(
                api.getSceneElementsIncludingDeleted(),
                restore(elements),
                api.getAppState(),
            ),
            captureUpdate: CaptureUpdateAction.NEVER,
        });
        if (wasEmpty) fit(api);
    },
});

export default function DrawingBoard({ path, board, readOnly }) {
    const [api, setApi] = useState(null);
    const scene = useMemo(() => api && createScene(api), [api]);
    const session = useBoardSession(path, board, scene, readOnly);
    const { copied, copy } = useShare(session);
    const [initialData] = useState(() => ({
        elements: restore(board.elements),
        files: board.files,
        scrollToContent: true,
    }));
    const fittedRef = useRef(false);

    // Text is measured before web fonts arrive, so measure it again afterwards
    useEffect(() => {
        if (!api) return undefined;
        const remeasure = () => {
            const state = api.getAppState();
            if (
                state.editingTextElement ||
                state.newElement ||
                state.selectedElementsAreBeingDragged
            )
                return;
            api.updateScene({
                elements: restore(api.getSceneElementsIncludingDeleted()),
                captureUpdate: CaptureUpdateAction.NEVER,
            });
        };
        document.fonts.addEventListener("loadingdone", remeasure);
        return () =>
            document.fonts.removeEventListener("loadingdone", remeasure);
    }, [api]);

    const onChange = (_elements, appState) => {
        if (!api || appState.isLoading) return;
        if (!fittedRef.current) {
            fittedRef.current = true;
            fit(api);
        }
        session.markDirty();
    };

    if (session.state.status === "gone") return <Gone />;

    return (
        <div className="board">
            <KeepBanner session={session} />
            <div className="board-canvas">
                <Excalidraw
                    excalidrawAPI={setApi}
                    initialData={initialData}
                    onChange={onChange}
                    viewModeEnabled={readOnly || undefined}
                    langCode="ru-RU"
                    name={session.info.title}
                    // On a phone this place is in the toolbar row, so the title moves to the menu
                    renderTopRightUI={(isMobile) =>
                        isMobile ? (
                            <Status session={session} />
                        ) : (
                            <TitleAndStatus session={session} />
                        )
                    }
                >
                    <MainMenu>
                        <MainMenu.ItemCustom className="board-menu-title">
                            <Title session={session} />
                        </MainMenu.ItemCustom>
                        {!readOnly && (
                            <MainMenu.Item
                                onSelect={(e) => {
                                    e.preventDefault();
                                    copy("view");
                                }}
                            >
                                {copied === "view" ? "Скопировано" : "Ссылка для просмотра"}
                            </MainMenu.Item>
                        )}
                        {!readOnly && (
                            <MainMenu.Item
                                onSelect={(e) => {
                                    e.preventDefault();
                                    copy("edit");
                                }}
                            >
                                {copied === "edit" ? "Скопировано" : "Ссылка для правки"}
                            </MainMenu.Item>
                        )}
                        <MainMenu.DefaultItems.SaveAsImage />
                        <MainMenu.DefaultItems.Export />
                        <MainMenu.DefaultItems.SearchMenu />
                        <MainMenu.DefaultItems.Help />
                        <MainMenu.Separator />
                        <MainMenu.DefaultItems.ToggleTheme />
                        <MainMenu.Separator />
                        {!readOnly && <MainMenu.DefaultItems.ClearCanvas />}
                        {!readOnly && (
                            <MainMenu.Item onSelect={session.remove}>
                                Удалить доску
                            </MainMenu.Item>
                        )}
                    </MainMenu>
                </Excalidraw>
            </div>
        </div>
    );
}
