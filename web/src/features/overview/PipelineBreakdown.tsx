import { Link } from "react-router-dom";
import type { ApplicationStatus } from "../../api/types";

const PIPELINE_STAGES: ReadonlyArray<{
  readonly key: ApplicationStatus;
  readonly label: string;
  readonly barColor: string;
}> = [
  { key: "submitted", label: "Submitted", barColor: "bg-[#2563EB]" },
  { key: "assessment", label: "Assessment", barColor: "bg-[#D97706]" },
  { key: "interview", label: "Interview", barColor: "bg-[#1D4ED8]" },
  { key: "offer", label: "Offer", barColor: "bg-[#16A34A]" },
  { key: "rejected", label: "Rejected", barColor: "bg-[#DC2626]" },
  { key: "withdrawn", label: "Withdrawn", barColor: "bg-[#A8A6A0]" },
];

interface PipelineBreakdownProps {
  readonly applicationsByStatus: Readonly<Record<ApplicationStatus, number>>;
}

export function PipelineBreakdown({
  applicationsByStatus,
}: PipelineBreakdownProps) {
  const maxCount = Math.max(
    1,
    ...PIPELINE_STAGES.map((stage) => applicationsByStatus[stage.key]),
  );

  return (
    <section
      aria-labelledby="pipeline-heading"
      className="min-w-0 rounded-lg border border-[#E6E4DF] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2.5">
        <h2
          id="pipeline-heading"
          className="text-[13px] font-semibold text-[#171717]"
        >
          Application pipeline
        </h2>
        <span className="text-[11px] text-[#76746E]">
          Current status counts
        </span>
      </div>

      <div className="space-y-2.5 px-4 py-3.5">
        {PIPELINE_STAGES.map((stage) => {
          const count = applicationsByStatus[stage.key];
          const widthPercent =
            count === 0 ? 0 : Math.max(6, Math.round((count / maxCount) * 100));
          return (
            <Link
              key={stage.key}
              to={`/applications?status=${stage.key}`}
              className="grid grid-cols-[88px_1fr_28px] items-center gap-3 rounded px-1 py-0.5 text-[12px] transition-colors hover:bg-[#FAF9F7]"
            >
              <span className="text-[#5C5B57]">{stage.label}</span>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-[#F1EFEA]"
                role="presentation"
              >
                {count > 0 ? (
                  <div
                    className={`h-full rounded-full ${stage.barColor}`}
                    style={{ width: `${widthPercent}%` }}
                  />
                ) : null}
              </div>
              <span className="text-right font-medium tabular-nums text-[#171717]">
                {count}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
