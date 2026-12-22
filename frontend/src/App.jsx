import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Message } from "./components/BoardChrome";
import HomePage from "./pages/HomePage";

// Excalidraw is heavy: load it only on the board page
const BoardPage = lazy(() => import("./pages/BoardPage"));
const DemoPage = lazy(() => import("./pages/DemoPage"));

const NotFound = () => (
    <Message>
        <h1>Страницы нет</h1>
        <a href="/">На главную</a>
    </Message>
);

export default function App() {
    return (
        <BrowserRouter>
            <Suspense fallback={null}>
                <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/demo" element={<DemoPage />} />
                    <Route path="/b/:boardKey" element={<BoardPage />} />
                    <Route path="/v/:boardKey" element={<BoardPage readOnly />} />
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </Suspense>
        </BrowserRouter>
    );
}
