const ADJECTIVES = ["Nimbus", "Cobalt", "Velvet", "Solstice", "Kite", "Harbor", "Atlas", "Lumen"];
const NOUNS = ["Fox", "Otter", "Falcon", "Mochi", "Cedar", "Comet", "Sparrow", "Pixel"];
const COLORS = ["#4f46e5", "#0284c7", "#059669", "#d97706", "#db2777", "#7c3aed"];

export interface PublicVisitor {
    id: string;
    handle: string;       // e.g. @cobalt-otter-42
    displayName: string;  // e.g. Cobalt Otter
    avatarColor: string;
    avatarUrl: string;    // dummy photo / illustrated avatar
    status: "IN" | "OUT_ERRAND" | "CLOCKED_OUT";
    lastActionAt: string;
}

export function createDummyVisitor(): PublicVisitor {
    const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
    const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
    const num = Math.floor(10 + Math.random() * 89);
    const handle = `@${adj.toLowerCase()}-${noun.toLowerCase()}-${num}`;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];

    // Dicebear / SVG dummy photo (no real user photos needed)
    const avatarUrl = `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(handle)}`;

    return {
        id: crypto.randomUUID(),
        handle,
        displayName: `${adj} ${noun}`,
        avatarColor: color,
        avatarUrl,
        status: "IN",
        lastActionAt: new Date().toISOString(),
    };
}