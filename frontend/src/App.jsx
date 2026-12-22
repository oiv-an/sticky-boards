import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Message } from "./components/BoardChrome";
import HomePage from "./pages/HomePage";

// Excalidraw is heavy: load it only on the board page
const BoardPage = lazy(() => import("./pages/BoardPage"));
const DemoPage = lazy(() => import("./pages/DemoPage"));
// The license shop exists only on sticky.ivol.pro and is not in the public repository: no file, no route
const [loadLicensePage] = Object.values(
    import.meta.glob("./pages/LicensePage.jsx"),
);
const LicensePage = loadLicensePage && lazy(loadLicensePage);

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
                    {/* A new page path must also be added to public/.htaccess and to the nginx page location */}
                    {LicensePage && (
                        <>
                            <Route path="/license" element={<LicensePage />} />
                            <Route path="/license/:code" element={<LicensePage />} />
                        </>
                    )}
                    <Route path="/b/:boardKey" element={<BoardPage />} />
                    <Route path="/v/:boardKey" element={<BoardPage readOnly />} />
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </Suspense>
        </BrowserRouter>
    );
}
