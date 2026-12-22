import StickerBoard from "../components/StickerBoard";
import { DEMO_BOARD } from "../utils/demoBoard";

/** A real sticker board without a server copy: edits stay on the page until it is reloaded */
export default function DemoPage() {
    return <StickerBoard path={null} board={DEMO_BOARD} />;
}
