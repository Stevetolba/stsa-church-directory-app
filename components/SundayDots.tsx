import type { SundayMark } from "@/lib/classAttendance";

export function sundayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const WORDS = { present: "present", absent: "absent", no_data: "no data" };

// Oldest to newest: filled is present, red ring absent, dashed no data.
export function SundayDots({ marks }: { marks: SundayMark[] }) {
  return (
    <span
      role="img"
      aria-label={marks.map((m) => `${sundayLabel(m.date)} ${WORDS[m.status]}`).join(", ") || "No Sundays yet"}
      className="flex shrink-0 gap-1"
    >
      {marks.map((m) => (
        <span
          key={m.date}
          className={`h-2.5 w-2.5 rounded-full border-[1.5px] ${
            m.status === "present"
              ? "border-status-active bg-status-active"
              : m.status === "absent"
                ? "border-status-inactive"
                : "border-dashed border-[#97A9B8]"
          }`}
        />
      ))}
    </span>
  );
}
