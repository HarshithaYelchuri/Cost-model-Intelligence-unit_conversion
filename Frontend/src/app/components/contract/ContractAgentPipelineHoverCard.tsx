"use client";

import { Link } from "react-router";
import { AlertCircle, ExternalLink, UserRoundPen } from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../ui/hover-card";
import { cn } from "../ui/utils";
import type { ContractResponse } from "../../api/apiClient";
import {
  CONTRACT_AGENT_PIPELINE_STEPS,
  agentPipelinePhaseToStepIndex,
  agentPipelinePhaseToLabel,
  contractAgentHoverVisible,
  getExtractionPollState,
} from "../../utils/contractAgentPipeline";

function formatPipelineUpdated(iso: unknown): string | null {
  if (typeof iso !== "string" || !iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

function PanelBody({ contract }: { contract: ContractResponse }) {
  const meta = contract.contract_metadata || {};
  const phase =
    typeof meta.agent_pipeline_phase === "string" ? meta.agent_pipeline_phase : "";
  const poll = getExtractionPollState(contract);
  const stepIdx = agentPipelinePhaseToStepIndex(phase || undefined);
  const phaseLabel = agentPipelinePhaseToLabel(phase || undefined);
  const updated = formatPipelineUpdated(meta.agent_pipeline_updated_at);
  const err =
    typeof meta.agent_pipeline_error === "string" ? meta.agent_pipeline_error : "";
  const hitl =
    meta.agent_hitl && typeof meta.agent_hitl === "object"
      ? (meta.agent_hitl as Record<string, unknown>)
      : null;
  const attempt =
    typeof meta.agent_pipeline_attempt === "number" ? meta.agent_pipeline_attempt : null;
  const holdReason =
    typeof meta.extraction_hold_reason === "string" ? meta.extraction_hold_reason : "";
  const validation = meta.agent_extraction_validation as Record<string, unknown> | undefined;

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
          Contract agent
        </p>
        <p className="text-sm font-medium text-foreground mt-0.5">{phaseLabel}</p>
        {attempt != null && attempt > 0 ? (
          <p className="text-xs text-muted-foreground">Materials / parse attempt {attempt}</p>
        ) : null}
        {updated ? (
          <p className="text-xs text-muted-foreground mt-1">Pipeline updated {updated}</p>
        ) : null}
      </div>

      {poll === "failed" && err ? (
        <div className="flex gap-2 rounded-md border border-destructive/35 bg-destructive/5 p-2 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span className="min-w-0 break-words">{err}</span>
        </div>
      ) : null}

      {poll === "hitl_pending" && hitl ? (
        <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-950 dark:text-amber-50">
          <UserRoundPen className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium">Paused for human review</p>
            {typeof hitl.kind === "string" ? (
              <p className="text-muted-foreground mt-0.5">Reason: {hitl.kind}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {contract.status === "On Hold" && holdReason ? (
        <p className="text-xs text-amber-900/95 dark:text-amber-100/95 leading-snug">{holdReason}</p>
      ) : null}

      {validation && typeof validation.validation_status === "string" ? (
        <div className="rounded-md border border-border bg-muted/40 px-2 py-1.5 text-[0.7rem] text-muted-foreground">
          <span className="font-medium text-foreground">Last extraction QA: </span>
          {String(validation.validation_status)}
          {Array.isArray(validation.validation_issues) && validation.validation_issues.length ? (
            <span className="block mt-1 text-[0.65rem]">
              {(validation.validation_issues as string[]).slice(0, 3).join(" · ")}
            </span>
          ) : null}
        </div>
      ) : null}

      <div>
        <p className="text-[0.65rem] font-medium text-muted-foreground mb-1.5">Stages</p>
        <ol className="space-y-0.5 max-h-40 overflow-y-auto pr-1">
          {CONTRACT_AGENT_PIPELINE_STEPS.map((step, i) => {
            const active = i === stepIdx;
            const done = i < stepIdx;
            return (
              <li
                key={step.id}
                className={cn(
                  "flex gap-2 rounded px-1.5 py-0.5 text-[0.7rem] leading-tight",
                  active && "bg-primary/12 border-l-2 border-primary pl-1",
                  done && !active && "text-muted-foreground",
                )}
              >
                <span className="w-3.5 shrink-0 text-center font-mono text-[0.65rem]">
                  {done ? "✓" : active ? "●" : ""}
                </span>
                <div className="min-w-0">
                  <span className={cn("font-medium", active && "text-foreground")}>
                    {step.shortLabel}
                  </span>
                  <span className="text-muted-foreground font-normal"> — {step.label}</span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <p className="text-[0.65rem] text-muted-foreground leading-snug border-t border-border pt-2">
        Hover stays open while you read. Open the contract for full review or the Agents page for
        live monitoring.
      </p>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem]">
        <Link
          to={`/contracts/${contract.id}`}
          className="text-primary hover:underline inline-flex items-center gap-0.5 font-medium"
          onClick={(e) => e.stopPropagation()}
        >
          Open contract <ExternalLink className="h-3 w-3 opacity-70" aria-hidden />
        </Link>
        <Link
          to="/agents"
          className="text-muted-foreground hover:text-foreground hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          Agents
        </Link>
      </div>
    </div>
  );
}

type HoverCardProps = {
  contract: ContractResponse;
  children: React.ReactNode;
  /** Radix align for list rows vs cards */
  align?: "start" | "center" | "end";
};

/**
 * Hover (desktop) popover for contract ingestion pipeline — mirrors Agent monitoring stages
 * without leaving the contracts list.
 */
export function ContractAgentPipelineHoverCard({
  contract,
  children,
  align = "start",
}: HoverCardProps) {
  if (!contractAgentHoverVisible(contract)) {
    return <>{children}</>;
  }

  return (
    <HoverCard openDelay={160} closeDelay={80}>
      <HoverCardTrigger asChild>
        <span
          className="inline-flex max-w-full cursor-help rounded-sm outline-offset-2 focus-visible:ring-2 focus-visible:ring-primary/35"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          }}
          tabIndex={0}
          role="button"
          aria-label="Show contract agent pipeline status"
        >
          {children}
        </span>
      </HoverCardTrigger>
      <HoverCardContent
        align={align}
        side="bottom"
        sideOffset={6}
        className="w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(72vh,26rem)] overflow-y-auto p-3 text-left shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <PanelBody contract={contract} />
      </HoverCardContent>
    </HoverCard>
  );
}
