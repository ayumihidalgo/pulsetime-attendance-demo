export type AttendanceAction = "CLOCK_IN" | "CLOCK_OUT" | "TAP_OUT" | "TAP_IN";

export interface Employee {
  id: string;
  employee_code: string;
  full_name: string;
  role_title: string;
  department: string;
  avatar_color: string;
  face_enrolled: boolean;
  face_descriptor?: number[] | null;
}

export interface AttendanceLog {
  id: string;
  employee_id: string;
  action: AttendanceAction;
  note?: string;
  method: "FACE_5PT" | "MANUAL_SELFIE" | "MANUAL_NO_SELFIE";
  distance_meters?: number | null;
  within_geofence: boolean;
  face_match_score?: number | null;
  created_at: string;
}

export type LiveStatus = "IN" | "OUT_ERRAND" | "CLOCKED_OUT" | "NOT_YET_IN";

export function deriveEmployeeStatus(logsToday: AttendanceLog[]): {
  status: LiveStatus;
  lastLog?: AttendanceLog;
} {
  if (!logsToday.length) return { status: "NOT_YET_IN" };
  const sorted = [...logsToday].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  const last = sorted[sorted.length - 1];
  if (last.action === "CLOCK_IN" || last.action === "TAP_IN") {
    return { status: "IN", lastLog: last };
  }
  if (last.action === "TAP_OUT") {
    return { status: "OUT_ERRAND", lastLog: last };
  }
  return { status: "CLOCKED_OUT", lastLog: last };
}

export function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    sum += (a[i] - b[i]) ** 2;
  }
  return Math.sqrt(sum);
}
