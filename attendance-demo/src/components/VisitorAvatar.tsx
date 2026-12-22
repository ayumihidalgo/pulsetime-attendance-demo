"use client";

import { useState } from "react";
import { PublicVisitor } from "@/lib/dummyVisitor";

export default function VisitorAvatar({ visitor }: { visitor: PublicVisitor }) {
    const [failed, setFailed] = useState(false);
    const initials = visitor.displayName
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2);

    if (failed) {
        return (
            <div
                className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white"
                style={{ backgroundColor: visitor.avatarColor }}
            >
                {initials}
            </div>
        );
    }

    return (
        <img
            src={visitor.avatarUrl}
            alt={visitor.displayName}
            onError={() => setFailed(true)}
            className="h-11 w-11 rounded-full border border-slate-200 bg-slate-100 object-cover"
        />
    );
}