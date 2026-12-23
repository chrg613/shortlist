import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  HelpCircle,
  MinusCircle,
  Send,
  XCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import type {
  ApplicationStatus,
  EffectiveDecision,
  LifecycleStatus,
} from "../../api/types";
import { formatApplicationStatus } from "../../lib/format";

type BadgeTone = "neutral" | "blue" | "green" | "amber" | "red";

const TONE_CLASSES: Readonly<Record<BadgeTone, string>> = {
  neutral: "border-[#E6E4DF] bg-[#FAF9F7] text-[#454440]",
  blue: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]",
  green: "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]",
  amber: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
  red: "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]",
};

interface StatusBadgeProps {
  readonly label: string;
  readonly tone: BadgeTone;
  readonly icon: ReactNode;
}

export function StatusBadge({ label, tone, icon }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      <span className="shrink-0" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
    </span>
  );
}

export function DecisionBadge({ decision }: { decision: EffectiveDecision }) {
  switch (decision) {
    case "SHORTLIST":
      return (
        <StatusBadge
          label="Shortlisted"
          tone="blue"
          icon={<CheckCircle2 size={12} strokeWidth={2} />}
        />
      );
    case "REVIEW":
      return (
        <StatusBadge
          label="Review"
          tone="amber"
          icon={<AlertCircle size={12} strokeWidth={2} />}
        />
      );
    case "BLOCK":
      return (
        <StatusBadge
          label="Blocked"
          tone="red"
          icon={<Ban size={12} strokeWidth={2} />}
        />
      );
    case "DUPLICATE":
      return (
        <StatusBadge
          label="Duplicate"
          tone="neutral"
          icon={<Copy size={12} strokeWidth={2} />}
        />
      );
    case "SKIP":
      return (
        <StatusBadge
          label="Skipped"
          tone="neutral"
          icon={<MinusCircle size={12} strokeWidth={2} />}
        />
      );
    case "ALREADY_APPLIED":
      return (
        <StatusBadge
          label="Applied"
          tone="green"
          icon={<Send size={12} strokeWidth={2} />}
        />
      );
    case "UNEVALUATED":
      return (
        <StatusBadge
          label="Unevaluated"
          tone="neutral"
          icon={<HelpCircle size={12} strokeWidth={2} />}
        />
      );
  }
}

export function ApplicationStatusBadge({
  status,
}: {
  status: ApplicationStatus;
}) {
  switch (status) {
    case "submitted":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="blue"
          icon={<Send size={12} strokeWidth={2} />}
        />
      );
    case "assessment":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="amber"
          icon={<Clock size={12} strokeWidth={2} />}
        />
      );
    case "interview":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="blue"
          icon={<AlertCircle size={12} strokeWidth={2} />}
        />
      );
    case "offer":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="green"
          icon={<CheckCircle2 size={12} strokeWidth={2} />}
        />
      );
    case "rejected":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="red"
          icon={<XCircle size={12} strokeWidth={2} />}
        />
      );
    case "withdrawn":
      return (
        <StatusBadge
          label={formatApplicationStatus(status)}
          tone="neutral"
          icon={<MinusCircle size={12} strokeWidth={2} />}
        />
      );
  }
}

export function LifecycleBadge({ status }: { status: LifecycleStatus }) {
  if (status === "active") {
    return (
      <span className="text-[11px] font-medium text-[#166534]">Active</span>
    );
  }
  if (status === "closed") {
    return (
      <span className="text-[11px] font-medium text-[#991B1B]">Closed</span>
    );
  }
  return (
    <span className="text-[11px] text-[#76746E]">Status unknown</span>
  );
}
