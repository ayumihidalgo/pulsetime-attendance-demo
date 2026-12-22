import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { PublicVisitor } from "./dummyVisitor";

const BOARD_STORAGE_KEY = "pulsetime_public_board";

export const SEEDED_VISITORS: PublicVisitor[] = [
    {
        id: "seed-1",
        handle: "@alex-demo",
        displayName: "Alex Rivera",
        avatarColor: "#4f46e5",
        avatarUrl: "https://api.dicebear.com/9.x/notionists/svg?seed=alex-demo",
        status: "IN",
        lastActionAt: new Date().toISOString(),
    },
    {
        id: "seed-2",
        handle: "@mia-ops",
        displayName: "Mia Santos",
        avatarColor: "#059669",
        avatarUrl: "https://api.dicebear.com/9.x/notionists/svg?seed=mia-ops",
        status: "OUT_ERRAND",
        lastActionAt: new Date().toISOString(),
    },
];

let client: SupabaseClient | null = null;

export function getSupabaseBoardClient(): SupabaseClient | null {
    if (client) return client;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    client = createClient(url, key);
    return client;
}

export function readLocalVisitors(): PublicVisitor[] {
    if (typeof window === "undefined") return SEEDED_VISITORS;
    try {
        const raw = localStorage.getItem(BOARD_STORAGE_KEY);
        if (!raw) return SEEDED_VISITORS;
        const parsed: PublicVisitor[] = JSON.parse(raw);
        return mergeVisitors(SEEDED_VISITORS, parsed);
    } catch {
        return SEEDED_VISITORS;
    }
}

export function writeLocalVisitors(visitors: PublicVisitor[]) {
    if (typeof window === "undefined") return;
    localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(visitors));
}

export function mergeVisitors(base: PublicVisitor[], incoming: PublicVisitor[]): PublicVisitor[] {
    const map = new Map<string, PublicVisitor>();
    for (const v of base) map.set(v.handle, v);
    for (const v of incoming) map.set(v.handle, v);
    return Array.from(map.values());
}

export async function fetchVisitors(): Promise<PublicVisitor[]> {
    const sb = getSupabaseBoardClient();
    if (!sb) return readLocalVisitors();

    const { data, error } = await sb
        .from("demo_visitors")
        .select("*")
        .order("last_action_at", { ascending: false })
        .limit(50);

    if (error || !data) {
        console.error("[visitorBoard] fetchVisitors failed:", error);
        return readLocalVisitors();
    }

    const mapped: PublicVisitor[] = data.map((row) => ({
        id: row.id,
        handle: row.handle,
        displayName: row.display_name,
        avatarColor: row.avatar_color,
        avatarUrl: row.avatar_url,
        status: row.status,
        lastActionAt: row.last_action_at,
    }));

    const merged = mergeVisitors(SEEDED_VISITORS, mapped);
    writeLocalVisitors(merged);
    return merged;
}

export async function upsertVisitorStatus(visitor: PublicVisitor): Promise<void> {
    const current = readLocalVisitors();
    const next = mergeVisitors(current, [visitor]);
    writeLocalVisitors(next);

    const sb = getSupabaseBoardClient();
    if (!sb) {
        console.warn("[visitorBoard] Supabase env vars missing; saved locally only.");
        return;
    }

    const { error } = await sb.from("demo_visitors").upsert(
        {
            id: visitor.id,
            handle: visitor.handle,
            display_name: visitor.displayName,
            avatar_url: visitor.avatarUrl,
            avatar_color: visitor.avatarColor,
            status: visitor.status,
            last_action_at: visitor.lastActionAt,
        },
        { onConflict: "handle" }
    );

    if (error) {
        console.error("[visitorBoard] upsertVisitorStatus failed:", error);
    }
}