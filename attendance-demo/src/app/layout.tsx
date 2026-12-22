import type { Metadata } from "next";
import "./globals.css";
import PwaRegistrar from "@/components/PwaRegistrar";

export const metadata: Metadata = {
  title: "PulseTime — Attendance Demo",
  description: "5-point facial enrollment, tap-order errands, and live department carousel board.",
  manifest: "/manifest.json",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-slate-100 antialiased">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
