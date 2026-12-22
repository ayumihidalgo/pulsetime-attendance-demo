"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Pause, Play, ChevronLeft, ChevronRight, ArrowLeft } from "lucide-react";
import { AttendanceLog, Employee, deriveEmployeeStatus } from "@/lib/types";

const DEMO_EMPLOYEES: Employee[] = [
  { id: "1", employee_code: "EMP-001", full_name: "Alex Rivera", role_title: "Frontend Dev", department: "Engineering", avatar_color: "#6366f1", face_enrolled: true },
  { id: "2", employee_code: "EMP-002", full_name: "Sam Cruz", role_title: "QA Engineer", department: "Engineering", avatar_color: "#0ea5e9", face_enrolled: true },
  { id: "3", employee_code: "EMP-003", full_name: "Mia Santos", role_title: "HR Specialist", department: "Operations", avatar_color: "#10b981", face_enrolled: true },
  { id: "4", employee_code: "EMP-004", full_name: "Ken Reyes", role_title: "Field Coordinator", department: "Operations", avatar_color: "#f59e0b", face_enrolled: true },
  { id: "5", employee_code: "EMP-005", full_name: "Jules Tan", role_title: "UI Designer", department: "Design & Marketing", avatar_color: "#ec4899", face_enrolled: true },
];

const BADGE_MAP = {
  IN: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  OUT_ERRAND: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  CLOCKED_OUT: "bg-slate-700/60 text-slate-300 border-slate-600",
  NOT_YET_IN: "bg-slate-800/80 text-slate-400 border-slate-700",
};

const LABEL_MAP = {
  IN: "IN OFFICE",
  OUT_ERRAND: "CLIENT VISIT / ERRAND",
  CLOCKED_OUT: "CLOCKED OUT",
  NOT_YET_IN: "NOT YET IN",
};

export default function BoardPage() {
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [deptIndex, setDeptIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  const departments = useMemo(
    () => Array.from(new Set(DEMO_EMPLOYEES.map((e) => e.department))),
    []
  );

  useEffect(() => {
    const load = () => {
      try {
        const raw = localStorage.getItem("attendance_demo_logs");
        if (raw) setLogs(JSON.parse(raw));
      } catch {}
    };
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!autoPlay) return;
    const t = setInterval(() => {
      setDeptIndex((i) => (i + 1) % departments.length);
    }, 5000);
    return () => clearInterval(t);
  }, [autoPlay, departments.length]);

  const currentDept = departments[deptIndex];
  const deptEmployees = DEMO_EMPLOYEES.filter((e) => e.department === currentDept);

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100 md:p-10">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="mb-2 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Clock Terminal
            </Link>
            <h1 className="text-3xl font-semibold tracking-tight">Live In/Out Board</h1>
            <p className="text-sm text-slate-400">
              Department Carousel &bull; <span className="text-indigo-300">{currentDept}</span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setDeptIndex((i) => (i - 1 + departments.length) % departments.length)}
              className="rounded-xl border border-white/10 bg-white/5 p-2 hover:bg-white/10"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setAutoPlay((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs hover:bg-white/10"
            >
              {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoPlay ? "Pause" : "Play"}
            </button>
            <button
              onClick={() => setDeptIndex((i) => (i + 1) % departments.length)}
              className="rounded-xl border border-white/10 bg-white/5 p-2 hover:bg-white/10"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mb-6 flex gap-2">
          {departments.map((d, idx) => (
            <button
              key={d}
              onClick={() => setDeptIndex(idx)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                idx === deptIndex
                  ? "bg-indigo-500 text-white"
                  : "bg-white/5 text-slate-400 hover:bg-white/10"
              }`}
            >
              {d}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {deptEmployees.map((emp) => {
            const empLogs = logs.filter((l) => l.employee_id === emp.id);
            const { status, lastLog } = deriveEmployeeStatus(empLogs);
            return (
              <div
                key={emp.id}
                className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white"
                    style={{ backgroundColor: emp.avatar_color }}
                  >
                    {emp.full_name.split(" ").map((n) => n[0]).join("")}
                  </div>
                  <div>
                    <h2 className="font-medium">{emp.full_name}</h2>
                    <p className="text-xs text-slate-400">{emp.role_title}</p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between">
                  <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${BADGE_MAP[status]}`}>
                    {LABEL_MAP[status]}
                  </span>
                  {lastLog && (
                    <span className="text-xs text-slate-400">
                      {new Date(lastLog.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                </div>

                {lastLog?.note && (
                  <p className="mt-2 truncate text-xs text-amber-200/80">
                    Note: {lastLog.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
