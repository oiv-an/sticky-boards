import { lazy, Suspense, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Gone, Message } from "../components/BoardChrome";
import StickerBoard from "../components/StickerBoard";
import { loadBoard } from "../utils/boardSync";

// Excalidraw is heavy: sticker boards must not load it
const DrawingBoard = lazy(() => import("../components/DrawingBoard"));
const ChartBoard = lazy(() => import("../components/ChartBoard"));
const BOARDS = { stickers: StickerBoard, chart: ChartBoard };

/** Strip under a board opened by the view link: people who got the link learn where it was made. */
const MadeHere = () => (
    <footer className="made-here">
        <span>Сделано в</span>
        <a href="https://sticky.ivol.pro" target="_blank" rel="noopener">
            Sticky Boards
        </a>
        <a href="https://t.me/olyanskiy_tech" target="_blank" rel="noopener">
            Telegram-канал
        </a>
    </footer>
);

export default function BoardPage({ readOnly = false }) {
    const { boardKey } = useParams();
    // A new key means a new board: remount everything
    const path = `/${readOnly ? "v" : "b"}/${boardKey}`;
    return <BoardLoader key={path} path={path} readOnly={readOnly} />;
}

function BoardLoader({ path, readOnly }) {
    const [board, setBoard] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let cancelled = false;
        loadBoard(path)
            .then((data) => !cancelled && setBoard(data))
            .catch((e) => !cancelled && setError(e));
        return () => {
            cancelled = true;
        };
    }, [path]);

    if (error?.status === 404) return <Gone />;
    if (error) {
        return (
            <Message>
                <h1>Не удалось загрузить доску</h1>
                <p>{error.message}</p>
                <button onClick={() => window.location.reload()}>
                    Повторить
                </button>
            </Message>
        );
    }
    if (!board) return <Message>Загрузка…</Message>;
    const Board = BOARDS[board.kind] ?? DrawingBoard;
    const content = <Board path={path} board={board} readOnly={readOnly} />;
    return (
        <Suspense fallback={<Message>Загрузка…</Message>}>
            {readOnly ? (
                <div className="view-page">
                    {content}
                    <MadeHere />
                </div>
            ) : (
                content
            )}
        </Suspense>
    );
}
