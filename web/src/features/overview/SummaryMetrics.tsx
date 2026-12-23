import type { OverviewData } from "../../api/types";

interface SummaryMetricsProps {
  readonly data: OverviewData;
}

export function SummaryMetrics({ data }: SummaryMetricsProps) {
  const metrics = [
    {
      label: "Total opportunities",
      value: data.totalOpportunities,
      note: `${data.totalCompanies} ${data.totalCompanies === 1 ? "company" : "companies"} tracked`,
    },
    {
      label: "Shortlisted",
      value: data.shortlistedOpportunities,
      note: "Not closed or applied; confirm availability",
    },
    {
      label: "Needs review",
      value: data.reviewOpportunities,
      note: "Open questions or unverified source",
    },
    {
      label: "Applications",
      value: data.totalApplications,
      note: "Local records only",
    },
  ] as const;

  return (
    <section aria-label="Summary metrics">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="rounded-lg border border-[#E6E4DF] bg-white px-4 py-3"
          >
            <p className="text-[12px] font-medium text-[#5C5B57]">
              {metric.label}
            </p>
            <p className="mt-1 text-[24px] font-semibold leading-none tabular-nums tracking-tight text-[#171717]">
              {metric.value}
            </p>
            <p className="mt-1.5 text-[11px] text-[#76746E]">{metric.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
