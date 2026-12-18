import { Printer } from "lucide-react";
import { Modal } from "../../components/Modal";
import { StatusBadge } from "../../components/StatusBadge";
import type { WeekScheduleItem } from "../../lib/types";

export function ProgrammeStructureModal({
  open,
  onClose,
  batchName,
  weeks,
}: {
  open: boolean;
  onClose: () => void;
  batchName: string;
  weeks: WeekScheduleItem[];
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Programme Week Schedule"
      subtitle={`${batchName} · ${weeks.length} weeks`}
      wide
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => window.print()}
          >
            <Printer className="h-3.5 w-3.5" />
            Print schedule
          </button>
          <button type="button" className="btn-primary-gradient px-4 py-1.5 text-xs" onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      <div className="overflow-x-auto rounded-xl border border-border-subtle">
        <table className="w-full border-collapse text-xs">
          <thead className="bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
            <tr>
              <th className="px-3 py-2 whitespace-nowrap">Week</th>
              <th className="px-3 py-2 whitespace-nowrap">Dates</th>
              <th className="px-3 py-2">Module / Content</th>
              <th className="px-3 py-2 whitespace-nowrap">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle bg-surface">
            {weeks.map((wk) => {
              const variant =
                wk.status === "Completed"
                  ? "completed"
                  : wk.status === "This week"
                  ? "active"
                  : "upcoming";
              return (
                <tr key={wk.week_number} className="hover:bg-surface-hover">
                  <td className="px-3 py-2 font-semibold text-ink whitespace-nowrap">
                    Week {wk.week_number}
                  </td>
                  <td className="px-3 py-2 text-ink-muted whitespace-nowrap">{wk.date_range}</td>
                  <td className="px-3 py-2 text-ink">
                    {wk.has_content ? (
                      <>
                        <span className="font-medium">{wk.title}</span>
                        <span className="ml-2 text-[11px] text-ink-muted">
                          ({wk.topics_count} topics)
                        </span>
                      </>
                    ) : (
                      <span className="text-ink-muted italic">No content: add or skip</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <StatusBadge label={wk.status} variant={variant} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
