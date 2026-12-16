export function parseTimeToMinutes(timeVal: unknown): number | null {
  if (timeVal === null || timeVal === undefined) return null;

  if (timeVal instanceof Date) {
    if (Number.isNaN(timeVal.getTime())) return null;
    return timeVal.getUTCHours() * 60 + timeVal.getUTCMinutes() + timeVal.getUTCSeconds() / 60;
  }

  const str = String(timeVal).trim();
  if (!str) return null;

  if (str.includes("T") || str.includes("Z")) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
    }
  }

  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hours = Number(ampmMatch[1]);
    const minutes = Number(ampmMatch[2]);
    const seconds = Number(ampmMatch[3] || 0);
    const period = ampmMatch[4]!.toUpperCase();
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
    if (period === "PM" && hours < 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;
    return hours * 60 + minutes + seconds / 60;
  }

  const h24Match = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (h24Match) {
    const hours = Number(h24Match[1]);
    const minutes = Number(h24Match[2]);
    const seconds = Number(h24Match[3] || 0);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
    return hours * 60 + minutes + seconds / 60;
  }

  return null;
}

export function parseTimeSlotRange(slotStr: string): { startMin: number; endMin: number } | null {
  const parts = slotStr.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const startMin = parseTimeToMinutes(parts[0]);
  const endMin = parseTimeToMinutes(parts[1]);
  if (startMin === null || endMin === null || startMin >= endMin) return null;
  return { startMin, endMin };
}

export function calculateScheduleHours(
  schedules: Array<{ slot_start: Date; slot_end: Date; break_duration_minutes?: number | null }>
): number {
  let totalMinutes = 0;
  for (const sch of schedules) {
    const startMin = parseTimeToMinutes(sch.slot_start);
    const endMin = parseTimeToMinutes(sch.slot_end);
    if (startMin === null || endMin === null) continue;
    let diff = endMin - startMin;
    if (diff < 0) diff += 24 * 60;
    const breakMin = Math.max(0, Number(sch.break_duration_minutes ?? 0));
    totalMinutes += Math.max(0, diff - breakMin);
  }
  return Number((totalMinutes / 60).toFixed(2));
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

export function formatTimeStr(timeVal: any): string {
  if (!timeVal) return "09:00 AM";

  if (timeVal instanceof Date) {
    if (Number.isNaN(timeVal.getTime())) return "-";
    const hours = timeVal.getUTCHours();
    const minutes = timeVal.getUTCMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 || 12;
    return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
  }

  const str = String(timeVal);
  if (str.includes("T") || str.includes("Z")) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const hours = d.getUTCHours();
      const minutes = d.getUTCMinutes();
      const ampm = hours >= 12 ? "PM" : "AM";
      const h12 = hours % 12 || 12;
      return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
    }
  }

  const parts = str.split(":");
  if (parts.length >= 2) {
    let hours = parseInt(parts[0] ?? "9", 10);
    const minutes = (parts[1] ?? "00").slice(0, 2);
    if (Number.isNaN(hours)) return str;
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
  }

  return str;
}

export function formatUtcSlotTime(date: Date | string | null | undefined): string {
  if (!date) return "09:00 AM";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return String(date);
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
}
