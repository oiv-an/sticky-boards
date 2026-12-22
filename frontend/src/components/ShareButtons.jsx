import { useState } from "react";
import { boardRequest } from "../utils/boardRequest";

const copyText = async (promise) => {
    try {
        // Safari allows copying only if the write starts right in the click
        const blob = promise.then((text) => new Blob([text], { type: "text/plain" }));
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    } catch {
        window.prompt("Ссылка", await promise);
    }
};

/** copy("view" | "edit"); copied is the kind copied last */
export function useShare(session) {
    const [copied, setCopied] = useState(null);
    const copy = (kind) => {
        const link =
            kind === "view"
                ? boardRequest(`${session.path}/view-link`, { method: "POST" }).then((r) => r.url)
                : Promise.resolve(window.location.href);
        copyText(link)
            .then(() => {
                setCopied(kind);
                setTimeout(() => setCopied(null), 2000);
            })
            .catch(session.fail);
    };
    return { copied, copy };
}

const Label = ({ wide, narrow }) => (
    <>
        <span className="wide">{wide}</span>
        <span className="narrow">{narrow}</span>
    </>
);

export default function ShareButtons({ session }) {
    const { copied, copy } = useShare(session);
    return (
        <>
            <button onClick={() => copy("edit")}>
                {copied === "edit" ? "Скопировано" : <Label wide="Ссылка для правки" narrow="Правка" />}
            </button>
            <button className="primary" onClick={() => copy("view")}>
                {copied === "view" ? "Скопировано" : <Label wide="Ссылка для просмотра" narrow="Просмотр" />}
            </button>
        </>
    );
}
