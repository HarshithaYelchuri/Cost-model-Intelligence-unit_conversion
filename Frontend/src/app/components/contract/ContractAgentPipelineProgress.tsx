import { Loader2 } from "lucide-react";
import { motion } from "motion/react";
import {
  CONTRACT_AGENT_PIPELINE_STEPS,
} from "../../utils/contractAgentPipeline";

type Props = {
  activeStepIndex: number;
  /** Extra line under the title (e.g. async / background processing) */
  hint?: string;
  className?: string;
};

/**
 * Full-width progress for contract agent stages (upload page, detail page while AI Processing).
 */
export function ContractAgentPipelineProgress({
  activeStepIndex,
  hint,
  className = "",
}: Props) {
  const safeIdx = Math.min(
    Math.max(activeStepIndex, 0),
    CONTRACT_AGENT_PIPELINE_STEPS.length - 1,
  );
  const label = CONTRACT_AGENT_PIPELINE_STEPS[safeIdx]?.label ?? "Working…";
  const pct = Math.min(100, ((Math.min(activeStepIndex, 5) + 1) / 6) * 100);

  return (
    <div
      className={`rounded-lg border border-border bg-muted/25 px-3 py-2 ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="min-w-0 truncate text-foreground" style={{ fontSize: "0.8125rem" }}>
            <span className="font-medium">Contract Agent</span>
            <span className="text-muted-foreground font-normal"> — {label}</span>
          </p>
          {hint ? (
            <p className="text-muted-foreground mt-0.5" style={{ fontSize: "0.6875rem" }}>
              {hint}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-2 h-0.5 w-full overflow-hidden rounded-full bg-muted">
        <motion.div
          className="h-full rounded-full bg-primary/85"
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.35 }}
        />
      </div>
    </div>
  );
}
