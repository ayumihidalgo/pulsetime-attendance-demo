"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Monitor,
  RefreshCw,
  ScanFace,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import FaceFivePointCamera from "@/components/FaceFivePointCamera";
import VisitorAvatar from "@/components/VisitorAvatar";
import { createDummyVisitor, PublicVisitor } from "@/lib/dummyVisitor";
import { getDistanceMeters } from "@/lib/geo";
import {
  AttendanceAction,
  AttendanceLog,
  Employee,
  deriveEmployeeStatus,
  euclideanDistance,
} from "@/lib/types";
import {
  SEEDED_VISITORS,
  fetchVisitors,
  getSupabaseBoardClient,
  mergeVisitors,
  upsertVisitorStatus,
} from "@/lib/visitorBoard";

interface AttendancePolicy {
  requireFaceVerify: boolean;
  enforceGeofence: boolean;
  officeLat: number;
  officeLng: number;
  radiusMeters: number;
}

interface VaultEntry {
  visitor: PublicVisitor;
  descriptor: number[];
}

type WorkspaceTab = "board" | "clock" | "logs" | "team";

const VAULT_KEY = "pulsetime_public_vault";

const DEFAULT_POLICY: AttendancePolicy = {
  requireFaceVerify: true,
  enforceGeofence: true,
  officeLat: Number(process.env.NEXT_PUBLIC_OFFICE_LAT || 14.3106),
  officeLng: Number(process.env.NEXT_PUBLIC_OFFICE_LNG || 121.0574),
  radiusMeters: Number(process.env.NEXT_PUBLIC_OFFICE_RADIUS_METERS || 150),
};

const INITIAL_EMPLOYEES: Employee[] = [
  {
    id: "1",
    employee_code: "EMP-001",
    full_name: "Alex Rivera",
    role_title: "Frontend Engineer",
    department: "Engineering",
    avatar_color: "#4f46e5",
    face_enrolled: false,
  },
  {
    id: "2",
    employee_code: "EMP-002",
    full_name: "Sam Cruz",
    role_title: "QA Specialist",
    department: "Engineering",
    avatar_color: "#0284c7",
    face_enrolled: false,
  },
  {
    id: "3",
    employee_code: "EMP-003",
    full_name: "Mia Santos",
    role_title: "HR Operations",
    department: "Operations",
    avatar_color: "#059669",
    face_enrolled: false,
  },
];

const ACTION_LABELS: Record<AttendanceAction, string> = {
  CLOCK_IN: "Clocked In",
  CLOCK_OUT: "Clocked Out",
  TAP_OUT: "On Errand / Visit",
  TAP_IN: "Returned to Office",
};

export default function HomePage() {
  // Public sandbox state
  const [vault, setVault] = useState<VaultEntry[]>([]);
  const [visitors, setVisitors] = useState<PublicVisitor[]>(SEEDED_VISITORS);
  const [draftVisitor, setDraftVisitor] = useState<PublicVisitor | null>(null);
  const [isEnrollingPublic, setIsEnrollingPublic] = useState(false);
  const [activeVisitor, setActiveVisitor] = useState<PublicVisitor | null>(null);
  const autoLoginLockRef = useRef<number>(0);

  // TV Board filter & search
  const [boardFilter, setBoardFilter] = useState<"ALL" | PublicVisitor["status"]>("ALL");
  const [boardQuery, setBoardQuery] = useState("");

  // Seeded employee fallback state
  const [employees, setEmployees] = useState<Employee[]>(INITIAL_EMPLOYEES);
  const [activeUser, setActiveUser] = useState<Employee | null>(null);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [policy, setPolicy] = useState<AttendancePolicy>(DEFAULT_POLICY);

  // Entry screen fields (2 fields + face circle)
  const [employeeIdInput, setEmployeeIdInput] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [authError, setAuthError] = useState("");
  const [showSignInHelper, setShowSignInHelper] = useState(false);

  // Workspace state (appears once inside)
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("board");
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [adminTab, setAdminTab] = useState<"policy" | "employees">("policy");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("Team Member");
  const [newDept, setNewDept] = useState("Engineering");

  // Clock & verification state
  const [now, setNow] = useState<Date | null>(null);
  const [errandNote, setErrandNote] = useState("");
  const [showErrandBox, setShowErrandBox] = useState(false);
  const [banner, setBanner] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  const lastScanRef = useRef<number>(0);

  const notify = (text: string, tone: "ok" | "warn" = "ok") => {
    setBanner({ tone, text });
    setTimeout(() => setBanner(null), 4000);
  };

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      const savedEmp = localStorage.getItem("attendance_demo_employees");
      const savedLogs = localStorage.getItem("attendance_demo_logs");
      const savedPolicy = localStorage.getItem("attendance_demo_policy");
      const rawVault = localStorage.getItem(VAULT_KEY);
      if (savedEmp) setEmployees(JSON.parse(savedEmp));
      if (savedLogs) setLogs(JSON.parse(savedLogs));
      if (savedPolicy) setPolicy({ ...DEFAULT_POLICY, ...JSON.parse(savedPolicy) });
      if (rawVault) setVault(JSON.parse(rawVault));
    } catch { }

    fetchVisitors().then(setVisitors);

    const sb = getSupabaseBoardClient();
    if (!sb) return;

    const channel = sb
      .channel("demo_visitors_feed")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "demo_visitors" },
        () => {
          fetchVisitors().then(setVisitors);
        }
      )
      .subscribe();

    return () => {
      sb.removeChannel(channel);
    };
  }, []);

  // 1. Public auto-login on return visit
  const handlePublicAutoFace = async (liveDescriptor: number[]) => {
    if (isEnrollingPublic || activeVisitor || activeUser) return;
    if (Date.now() - autoLoginLockRef.current < 2500) return;

    let best: { entry: VaultEntry; dist: number } | null = null;
    for (const entry of vault) {
      const dist = euclideanDistance(entry.descriptor, liveDescriptor);
      if (!best || dist < best.dist) best = { entry, dist };
    }

    if (best && best.dist < 0.55) {
      autoLoginLockRef.current = Date.now();
      const updated: PublicVisitor = {
        ...best.entry.visitor,
        status: "IN",
        lastActionAt: new Date().toISOString(),
      };
      setActiveVisitor(updated);
      setActiveTab("board");
      await upsertVisitorStatus(updated);
      setVisitors((prev) => mergeVisitors(prev, [updated]));
      notify(`Welcome back, ${updated.displayName} (${updated.handle})`);
    }
  };

  const startPublicEnrollment = () => {
    setDraftVisitor(createDummyVisitor());
    setIsEnrollingPublic(true);
  };

  const shuffleDraftVisitor = () => {
    setDraftVisitor(createDummyVisitor());
  };

  const handlePublicEnrollCapture = async ({
    descriptor,
  }: {
    dataUrl: string;
    pointsDetected: number;
    descriptor: number[] | null;
  }) => {
    if (!draftVisitor) return;
    if (!descriptor) {
      notify("No 5-point face locked. Center your face and try again.", "warn");
      return;
    }

    const published: PublicVisitor = {
      ...draftVisitor,
      status: "IN",
      lastActionAt: new Date().toISOString(),
    };

    const nextVault = [
      ...vault.filter((v) => v.visitor.handle !== published.handle),
      { visitor: published, descriptor },
    ];
    setVault(nextVault);
    localStorage.setItem(VAULT_KEY, JSON.stringify(nextVault));

    await upsertVisitorStatus(published);
    setVisitors((prev) => mergeVisitors(prev, [published]));
    setActiveVisitor(published);
    setIsEnrollingPublic(false);
    setDraftVisitor(null);
    setActiveTab("board");
    notify(`Enrolled as ${published.handle}!`);
  };

  const clearMyLocalFace = () => {
    localStorage.removeItem(VAULT_KEY);
    setVault([]);
    setActiveVisitor(null);
    setIsEnrollingPublic(false);
    setDraftVisitor(null);
    notify("Cleared local face vault on this browser.");
  };

  const updatePublicStatus = async (status: PublicVisitor["status"]) => {
    if (!activeVisitor) return;
    const updated: PublicVisitor = {
      ...activeVisitor,
      status,
      lastActionAt: new Date().toISOString(),
    };
    setActiveVisitor(updated);
    const nextVault = vault.map((v) =>
      v.visitor.handle === updated.handle ? { ...v, visitor: updated } : v
    );
    setVault(nextVault);
    localStorage.setItem(VAULT_KEY, JSON.stringify(nextVault));
    await upsertVisitorStatus(updated);
    setVisitors((prev) => mergeVisitors(prev, [updated]));
    notify(`${updated.displayName}: ${status.replace("_", " ")}`);
  };

  // Seeded employee helpers
  const saveEmployees = (next: Employee[]) => {
    setEmployees(next);
    localStorage.setItem("attendance_demo_employees", JSON.stringify(next));
  };

  const saveLogs = (next: AttendanceLog[]) => {
    setLogs(next);
    localStorage.setItem("attendance_demo_logs", JSON.stringify(next));
  };

  const savePolicy = (next: AttendancePolicy) => {
    setPolicy(next);
    localStorage.setItem("attendance_demo_policy", JSON.stringify(next));
    setShowPolicyModal(false);
    notify("Attendance policy saved.");
  };

  const checkGeofence = async (): Promise<{ distance: number | null; within: boolean }> => {
    if (!policy.enforceGeofence || !navigator.geolocation) {
      return { distance: null, within: true };
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const distance = getDistanceMeters(
            pos.coords.latitude,
            pos.coords.longitude,
            policy.officeLat,
            policy.officeLng
          );
          resolve({ distance, within: distance <= policy.radiusMeters });
        },
        () => resolve({ distance: null, within: false }),
        { enableHighAccuracy: true, timeout: 5000 }
      );
    });
  };

  const commitAttendanceForUser = async (
    user: Employee,
    action: AttendanceAction,
    opts?: { faceMatchScore?: number | null; method?: AttendanceLog["method"] }
  ) => {
    const geo = await checkGeofence();
    const entry: AttendanceLog = {
      id: crypto.randomUUID(),
      employee_id: user.id,
      action,
      note: action === "TAP_OUT" ? errandNote.trim() || "Client visit / Errand" : undefined,
      method: opts?.method || (policy.requireFaceVerify ? "FACE_5PT" : "MANUAL_NO_SELFIE"),
      distance_meters: geo.distance,
      within_geofence: geo.within,
      face_match_score: opts?.faceMatchScore ?? null,
      created_at: new Date().toISOString(),
    };

    saveLogs([...logs, entry]);
    setErrandNote("");
    setShowErrandBox(false);
    notify(`${user.full_name}: ${ACTION_LABELS[action]}`, geo.within ? "ok" : "warn");
  };

  const handleClockInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");

    const code = employeeIdInput.trim().toUpperCase();
    const match = employees.find((emp) => emp.employee_code.toUpperCase() === code);
    if (!match) {
      setAuthError("Employee ID not found. Try EMP-001.");
      return;
    }
    if (pinInput.trim() !== "1234") {
      setAuthError("Invalid PIN. Use demo PIN 1234.");
      return;
    }

    setEmployeeIdInput("");
    setPinInput("");
    setActiveUser(match);
    setActiveTab(match.face_enrolled ? "board" : "clock");

    if (match.face_enrolled) {
      const userLogs = logs.filter((l) => l.employee_id === match.id);
      const { status } = deriveEmployeeStatus(userLogs);
      if (status === "NOT_YET_IN" || status === "CLOCKED_OUT") {
        await commitAttendanceForUser(match, "CLOCK_IN", { method: "MANUAL_SELFIE" });
      }
    }
  };

  const handleAutoFaceSignIn = async (descriptor: number[]) => {
    if (vault.length > 0) {
      await handlePublicAutoFace(descriptor);
      return;
    }

    const nowMs = Date.now();
    if (nowMs - lastScanRef.current < 2500) return;

    let bestMatch: Employee | null = null;
    let bestDistance = Infinity;

    for (const emp of employees) {
      if (!emp.face_enrolled || !emp.face_descriptor) continue;
      const dist = euclideanDistance(emp.face_descriptor, descriptor);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestMatch = emp;
      }
    }

    if (bestMatch && bestDistance < 0.55) {
      lastScanRef.current = nowMs;
      setActiveUser(bestMatch);
      setActiveTab("board");

      const userLogs = logs.filter((l) => l.employee_id === bestMatch!.id);
      const { status } = deriveEmployeeStatus(userLogs);
      if (status === "NOT_YET_IN" || status === "CLOCKED_OUT") {
        await commitAttendanceForUser(bestMatch, "CLOCK_IN", {
          method: "FACE_5PT",
          faceMatchScore: Number((1 - bestDistance).toFixed(2)),
        });
      } else {
        notify(`Welcome back, ${bestMatch.full_name} (face verified).`);
      }
    }
  };

  const handleEnroll = ({
    descriptor,
  }: {
    dataUrl: string;
    pointsDetected: number;
    descriptor: number[] | null;
  }) => {
    if (!activeUser) return;
    if (!descriptor) {
      notify("No 5-point face detected. Center your face inside the circle.", "warn");
      return;
    }
    const updated: Employee = {
      ...activeUser,
      face_enrolled: true,
      face_descriptor: descriptor,
    };
    saveEmployees(employees.map((e) => (e.id === activeUser.id ? updated : e)));
    setActiveUser(updated);
    setActiveTab("board");
    notify("Face enrolled! Opening the live board.");
  };

  const handleProvisionEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const emp: Employee = {
      id: crypto.randomUUID(),
      employee_code: `EMP-${String(employees.length + 1).padStart(3, "0")}`,
      full_name: newName.trim(),
      role_title: newRole.trim() || "Team Member",
      department: newDept,
      avatar_color: "#4f46e5",
      face_enrolled: false,
    };
    saveEmployees([...employees, emp]);
    setNewName("");
    setShowPolicyModal(false);
    notify(`Created ${emp.employee_code} (PIN: 1234).`);
  };

  const resetEmployeeFace = (id: string) => {
    const next = employees.map((e) =>
      e.id === id ? { ...e, face_enrolled: false, face_descriptor: undefined } : e
    );
    saveEmployees(next);
    if (activeUser?.id === id) {
      setActiveUser({ ...activeUser, face_enrolled: false, face_descriptor: undefined });
    }
    notify("Face enrollment reset.");
  };

  const myLogs = useMemo(() => {
    if (!activeUser) return [];
    return logs
      .filter((l) => l.employee_id === activeUser.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [activeUser, logs]);

  const { status } = deriveEmployeeStatus(myLogs);

  const visitorCounts = useMemo(() => {
    return visitors.reduce(
      (acc, v) => {
        if (v.status === "IN") acc.in += 1;
        else if (v.status === "OUT_ERRAND") acc.errand += 1;
        else acc.out += 1;
        return acc;
      },
      { in: 0, errand: 0, out: 0 }
    );
  }, [visitors]);

  const filteredVisitors = useMemo(() => {
    return visitors.filter((v) => {
      const matchesStatus = boardFilter === "ALL" || v.status === boardFilter;
      const q = boardQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        v.displayName.toLowerCase().includes(q) ||
        v.handle.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [visitors, boardFilter, boardQuery]);

  const isInsideWorkspace = Boolean(activeVisitor || (activeUser && activeUser.face_enrolled));
  const currentLabel = activeVisitor ? activeVisitor.handle : activeUser?.full_name;

  return (
    <main className="flex min-h-screen flex-col bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold tracking-tight text-slate-900">PulseTime</p>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                  Public Sandbox
                </span>
              </div>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {now
                  ? `${now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · ${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                  : "Loading clock…"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {vault.length > 0 && (
              <button
                type="button"
                onClick={clearMyLocalFace}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear local face
              </button>
            )}
            {activeUser && (
              <button
                type="button"
                onClick={() => setShowPolicyModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Settings className="h-3.5 w-3.5" /> Admin
              </button>
            )}
            <Link
              href="/board"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Monitor className="h-3.5 w-3.5" /> Full TV
            </Link>
            {isInsideWorkspace && (
              <button
                type="button"
                onClick={() => {
                  setActiveVisitor(null);
                  setActiveUser(null);
                }}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {banner && (
          <div
            className={`mb-6 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${banner.tone === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{banner.text}</span>
          </div>
        )}

        {/* FIRST-TIME PUBLIC ENROLLMENT */}
        {isEnrollingPublic && draftVisitor && (
          <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/60">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700">
                First-Time Sandbox Persona
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsEnrollingPublic(false);
                  setDraftVisitor(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-3">
                <VisitorAvatar visitor={draftVisitor} />
                <div>
                  <p className="text-sm font-semibold text-slate-900">{draftVisitor.displayName}</p>
                  <p className="text-xs text-slate-500">{draftVisitor.handle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={shuffleDraftVisitor}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Shuffle
              </button>
            </div>

            <p className="mt-3 text-xs text-slate-500">
              Your face vector stays only in this browser. The TV Board only shows your dummy name and avatar.
            </p>

            <div className="mt-5">
              <FaceFivePointCamera mode="enroll" onCapture={handlePublicEnrollCapture} />
            </div>
          </div>
        )}

        {/* ENTRY SCREEN */}
        {!isEnrollingPublic && !isInsideWorkspace && (
          <div className="mx-auto max-w-md rounded-3xl border border-slate-200/90 bg-white p-7 shadow-xl shadow-slate-200/60">
            <div className="mb-6 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-medium text-indigo-700">
                <ScanFace className="h-3.5 w-3.5" /> Auto Face + ID Clock-In
              </span>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
                Clock In
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Return visitors auto-sign in via face; new visitors can enroll with a dummy handle.
              </p>
            </div>

            <div className="mx-auto mb-5 flex flex-col items-center">
              <div className="relative h-44 w-44 overflow-hidden rounded-full border-4 border-indigo-100 bg-slate-950 shadow-inner ring-4 ring-indigo-500/10">
                <FaceFivePointCamera
                  mode="verify"
                  compact
                  onCapture={({ descriptor }) => descriptor && handleAutoFaceSignIn(descriptor)}
                  onAutoDetect={handleAutoFaceSignIn}
                />
              </div>
              <p className="mt-2.5 text-[11px] font-medium text-slate-500">
                {vault.length > 0
                  ? "Scanning for enrolled local face…"
                  : "Scanning 5-point landmarks automatically…"}
              </p>
            </div>

            <button
              type="button"
              onClick={startPublicEnrollment}
              className="mb-5 flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Sparkles className="h-4 w-4" /> First time? Enroll face & get dummy ID
            </button>

            <form onSubmit={handleClockInSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Employee ID</label>
                <input
                  value={employeeIdInput}
                  onChange={(e) => setEmployeeIdInput(e.target.value)}
                  placeholder="EMP-001"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tracking-widest text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                />
              </div>

              {authError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
              >
                <LogIn className="h-4 w-4" /> Clock In
              </button>
            </form>

            <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <span>Need seeded test accounts?</span>
              <button
                type="button"
                onClick={() => setShowSignInHelper((v) => !v)}
                className="font-semibold text-indigo-600 hover:underline"
              >
                Sign in help
              </button>
            </div>

            {showSignInHelper && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                Demo IDs: <span className="font-mono font-semibold">EMP-001</span>,{" "}
                <span className="font-mono font-semibold">EMP-002</span>,{" "}
                <span className="font-mono font-semibold">EMP-003</span> · PIN:{" "}
                <span className="font-mono font-semibold">1234</span>
              </div>
            )}
          </div>
        )}

        {/* SEEDED EMPLOYEE FIRST-TIME ENROLLMENT */}
        {!isEnrollingPublic && activeUser && !activeUser.face_enrolled && (
          <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700">
              First-Time Setup
            </span>
            <h2 className="mt-3 text-xl font-semibold">Enroll 5-Point Face</h2>
            <p className="mt-1 text-xs text-slate-500">
              {activeUser.full_name} ({activeUser.employee_code})
            </p>
            <div className="mt-5">
              <FaceFivePointCamera mode="enroll" onCapture={handleEnroll} />
            </div>
          </div>
        )}

        {/* WORKSPACE SHELL */}
        {!isEnrollingPublic && isInsideWorkspace && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <nav className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                {[
                  { id: "board", label: "TV Board", icon: LayoutDashboard },
                  { id: "clock", label: "My Clock", icon: Clock },
                  { id: "logs", label: "Logs", icon: ShieldCheck },
                  { id: "team", label: "Team", icon: Users },
                ].map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id as WorkspaceTab)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${activeTab === id
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                ))}
              </nav>

              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1">
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" /> {policy.radiusMeters}m geofence
                </span>
                <span className="font-medium text-slate-800">{currentLabel}</span>
              </div>
            </div>

            {activeTab === "board" && (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium text-slate-500">In Office</p>
                    <p className="mt-1 text-3xl font-semibold text-emerald-600">{visitorCounts.in}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium text-slate-500">On Errand / Visit</p>
                    <p className="mt-1 text-3xl font-semibold text-amber-600">{visitorCounts.errand}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium text-slate-500">Clocked Out</p>
                    <p className="mt-1 text-3xl font-semibold text-slate-700">{visitorCounts.out}</p>
                  </div>
                </div>

                <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "ALL", label: `All (${visitors.length})` },
                        { key: "IN", label: `In (${visitorCounts.in})` },
                        { key: "OUT_ERRAND", label: `Errand (${visitorCounts.errand})` },
                        { key: "CLOCKED_OUT", label: `Out (${visitorCounts.out})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setBoardFilter(tab.key)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${boardFilter === tab.key
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                          }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <input
                    value={boardQuery}
                    onChange={(e) => setBoardQuery(e.target.value)}
                    placeholder="Search name or @handle…"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white sm:w-60"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredVisitors.map((visitor) => {
                    const isMe = activeVisitor?.handle === visitor.handle;
                    return (
                      <div
                        key={visitor.handle}
                        className={`flex items-center justify-between rounded-2xl border bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md ${isMe
                            ? "border-indigo-300 ring-2 ring-indigo-500/15 shadow-sm"
                            : "border-slate-200/90 shadow-sm"
                          }`}
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="relative shrink-0">
                            <VisitorAvatar visitor={visitor} />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white ${visitor.status === "IN"
                                  ? "bg-emerald-500"
                                  : visitor.status === "OUT_ERRAND"
                                    ? "bg-amber-500"
                                    : "bg-slate-400"
                                }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {visitor.displayName}
                              </p>
                              {isMe && (
                                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  You
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-slate-500">{visitor.handle}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                              {new Date(visitor.lastActionAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`ml-2 shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${visitor.status === "IN"
                              ? "bg-emerald-50 text-emerald-700"
                              : visitor.status === "OUT_ERRAND"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                        >
                          {visitor.status === "IN"
                            ? "IN"
                            : visitor.status === "OUT_ERRAND"
                              ? "ERRAND"
                              : "OUT"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === "clock" && activeVisitor && (
              <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                <div className="flex items-center gap-3">
                  <VisitorAvatar visitor={activeVisitor} />
                  <div>
                    <h2 className="text-base font-semibold">{activeVisitor.displayName}</h2>
                    <p className="text-xs text-slate-500">{activeVisitor.handle}</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => updatePublicStatus("IN")}
                    className="rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Clock In
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePublicStatus("OUT_ERRAND")}
                    className="rounded-xl bg-amber-500 py-2.5 text-xs font-semibold text-white hover:bg-amber-400"
                  >
                    Errand
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePublicStatus("CLOCKED_OUT")}
                    className="rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Clock Out
                  </button>
                </div>
              </div>
            )}

            {activeTab === "clock" && activeUser && activeUser.face_enrolled && (
              <div className="grid gap-6 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">Shift Controls</h2>
                    <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
                      {status === "IN"
                        ? "In Office"
                        : status === "OUT_ERRAND"
                          ? "On Errand"
                          : status === "CLOCKED_OUT"
                            ? "Clocked Out"
                            : "Not Clocked In"}
                    </span>
                  </div>

                  {status === "IN" ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => commitAttendanceForUser(activeUser, "CLOCK_OUT")}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3.5 text-sm font-semibold text-white hover:bg-slate-800"
                      >
                        <LogOut className="h-4 w-4" /> Clock Out
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowErrandBox((v) => !v)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 py-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <Briefcase className="h-4 w-4" /> Errand / Client Visit (Tap Out)
                      </button>
                    </div>
                  ) : status === "OUT_ERRAND" ? (
                    <button
                      type="button"
                      onClick={() => commitAttendanceForUser(activeUser, "TAP_IN")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-3.5 text-sm font-semibold text-white hover:bg-sky-500"
                    >
                      <ArrowRight className="h-4 w-4" /> Return to Office (Tap In)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => commitAttendanceForUser(activeUser, "CLOCK_IN")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-semibold text-white hover:bg-emerald-500"
                    >
                      <LogIn className="h-4 w-4" /> Clock In
                    </button>
                  )}

                  {showErrandBox && status === "IN" && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2">
                      <input
                        value={errandNote}
                        onChange={(e) => setErrandNote(e.target.value)}
                        placeholder="Destination or client note"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitAttendanceForUser(activeUser, "TAP_OUT")}
                        className="w-full rounded-lg bg-amber-600 py-2 text-xs font-semibold text-white hover:bg-amber-500"
                      >
                        Confirm Errand Tap Out
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    My Tap History
                  </h3>
                  <ul className="space-y-2">
                    {myLogs.map((l) => (
                      <li
                        key={l.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-medium text-slate-800">{ACTION_LABELS[l.action]}</p>
                          {l.note && <p className="text-[11px] text-amber-700">{l.note}</p>}
                        </div>
                        <span className="tabular-nums text-slate-500">
                          {new Date(l.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {activeTab === "logs" && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Employee</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Geofence</th>
                      <th className="px-4 py-3 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...logs].reverse().map((l) => {
                      const emp = employees.find((e) => e.id === l.employee_id);
                      return (
                        <tr key={l.id}>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {emp?.full_name || l.employee_id}
                          </td>
                          <td className="px-4 py-3 text-slate-600">{ACTION_LABELS[l.action]}</td>
                          <td className="px-4 py-3">
                            {l.distance_meters !== null && l.distance_meters !== undefined ? (
                              <span
                                className={
                                  l.within_geofence ? "text-emerald-700" : "text-amber-700"
                                }
                              >
                                {l.distance_meters}m
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-slate-500">
                            {new Date(l.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === "team" && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {employees.map((emp) => (
                  <div
                    key={emp.id}
                    className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{emp.full_name}</p>
                      <p className="text-xs text-slate-500">
                        {emp.employee_code} · {emp.role_title}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-slate-600">
                        Face: {emp.face_enrolled ? "Enrolled" : "Not enrolled"}
                      </p>
                    </div>
                    {emp.face_enrolled && (
                      <button
                        type="button"
                        onClick={() => resetEmployeeFace(emp.id)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                      >
                        Reset Face
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="mx-auto w-full max-w-6xl px-4 pb-8 pt-2 text-center text-[11px] text-slate-400 sm:px-6">
        Face descriptors stay strictly in your browser's local vault · TV Board shows dummy personas only.
      </footer>

      {showPolicyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">Admin Console</h2>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => setAdminTab("policy")}
                className={`rounded-lg py-2 font-medium ${adminTab === "policy" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
              >
                Policy
              </button>
              <button
                type="button"
                onClick={() => setAdminTab("employees")}
                className={`rounded-lg py-2 font-medium ${adminTab === "employees" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
              >
                Add Employee
              </button>
            </div>

            {adminTab === "policy" ? (
              <div className="space-y-3 text-xs">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-3">
                  <span>Require face verification</span>
                  <input
                    type="checkbox"
                    checked={policy.requireFaceVerify}
                    onChange={(e) =>
                      setPolicy({ ...policy, requireFaceVerify: e.target.checked })
                    }
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-3">
                  <span>Enforce GPS geofence</span>
                  <input
                    type="checkbox"
                    checked={policy.enforceGeofence}
                    onChange={(e) =>
                      setPolicy({ ...policy, enforceGeofence: e.target.checked })
                    }
                  />
                </label>
                <div>
                  <label className="mb-1 block text-slate-500">Radius (meters)</label>
                  <input
                    type="number"
                    value={policy.radiusMeters}
                    onChange={(e) =>
                      setPolicy({ ...policy, radiusMeters: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => savePolicy(policy)}
                  className="w-full rounded-xl bg-indigo-600 py-2.5 font-semibold text-white hover:bg-indigo-500"
                >
                  Save Policy
                </button>
              </div>
            ) : (
              <form onSubmit={handleProvisionEmployee} className="space-y-3 text-xs">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Full name"
                  required
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
                <input
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  placeholder="Role title"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
                <select
                  value={newDept}
                  onChange={(e) => setNewDept(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                >
                  <option>Engineering</option>
                  <option>Operations</option>
                  <option>Design & Marketing</option>
                </select>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-indigo-600 py-2.5 font-semibold text-white hover:bg-indigo-500"
                >
                  Create Employee (PIN: 1234)
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
}