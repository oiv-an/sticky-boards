import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { initErrorReporter } from "./utils/errorReporter";

// Frontend errors -> /api/client-error -> optional Telegram bot of the site owner
initErrorReporter();

ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>,
);
