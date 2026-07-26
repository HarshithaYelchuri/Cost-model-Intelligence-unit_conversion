import {
  Check,
  Loader2,
  Circle,
  AlertCircle,
  Upload,
  FileSearch,
  Sparkles,
  FileText,
  Package,
  CheckCircle2,
} from 'lucide-react';
import {
  CONTRACT_AGENT_PIPELINE_STEPS,
  type PipelineRunStatus,
} from '../utils/contractAgentPipeline';

interface ContractAgentPipelineFlowProps {
  /** 0..5 = current step while running; 5 when finished; -1 = idle */
  activeStepIndex: number;
  status: PipelineRunStatus;
  compact?: boolean;
  /** Tighter padding and smaller controls (e.g. agent cards) */
  dense?: boolean;
}

const STEP_ICONS = [Upload, FileSearch, Sparkles, FileText, Package, CheckCircle2] as const;

function stepVisual(
  idx: number,
  activeStepIndex: number,
  status: PipelineRunStatus
): 'done' | 'current' | 'pending' | 'error' | 'hold_final' {
  if (status === 'idle' || activeStepIndex < 0) return 'pending';
  if (status === 'complete') return 'done';
  if (status === 'hold') {
    if (idx < 5) return 'done';
    return 'hold_final';
  }
  if (status === 'error') {
    if (idx < activeStepIndex) return 'done';
    if (idx === activeStepIndex) return 'error';
    return 'pending';
  }
  if (status === 'hitl') {
    if (idx === 0) return 'done';
    if (idx === 1) return 'current';
    return 'pending';
  }
  if (status === 'running') {
    if (idx < activeStepIndex) return 'done';
    if (idx === activeStepIndex) return 'current';
    return 'pending';
  }
  return 'pending';
}

function pipelineProgressPercent(status: PipelineRunStatus, activeStepIndex: number): number {
  if (status === 'complete') return 100;
  if (status === 'idle' || activeStepIndex < 0) return 0;
  if (status === 'hold') return Math.min(100, Math.round((5 / 6) * 100));
  return Math.min(100, Math.round(((activeStepIndex + 1) / 6) * 100));
}

export function ContractAgentPipelineFlow({
  activeStepIndex,
  status,
  compact,
  dense,
}: ContractAgentPipelineFlowProps) {
  const progress = pipelineProgressPercent(status, activeStepIndex);
  const box = dense ? 'mb-1 h-9 w-9 rounded-xl' : 'mb-1.5 h-11 w-11 rounded-2xl';
  const iconSz = dense ? 'h-4 w-4' : 'h-5 w-5';

  return (
    <div
      className={`w-full ${
        compact
          ? ''
          : `rounded-xl border border-border bg-gradient-to-br from-muted/25 via-muted/15 to-background ${dense ? 'p-3' : 'p-4'}`
      }`}
      aria-label="Contract ingestion pipeline"
    >
      {!compact && (
        <div
          className={`flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between ${dense ? 'mb-2' : 'mb-4'}`}
        >
          <div>
            <h4
              className="text-foreground font-semibold tracking-tight"
              style={{ fontSize: dense ? '0.8125rem' : '0.875rem' }}
            >
              Ingestion pipeline
            </h4>
            {!dense && (
              <p className="mt-0.5 text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                PDF → extract → map → save. Runs in the background.
              </p>
            )}
          </div>
          <div
            className="text-muted-foreground tabular-nums sm:text-right"
            style={{ fontSize: dense ? '0.625rem' : '0.6875rem', fontWeight: 600, letterSpacing: '0.04em' }}
          >
            {status === 'idle' || activeStepIndex < 0
              ? 'Idle'
              : status === 'complete'
                ? 'Complete'
                : `${progress}%`}
          </div>
        </div>
      )}

      {!compact && (
        <div className={dense ? 'mb-3' : 'mb-5'}>
          <div className={`w-full overflow-hidden rounded-full bg-muted/80 ${dense ? 'h-1.5' : 'h-2'}`}>
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${
                status === 'error'
                  ? 'bg-destructive'
                  : status === 'hold'
                    ? 'bg-amber-500'
                    : 'bg-primary'
              }`}
              style={{ width: `${progress}%` }}
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>
      )}

      <ol
        className={`m-0 list-none p-0 ${
          compact
            ? 'flex flex-col gap-2'
            : `grid grid-cols-3 ${dense ? 'gap-2 sm:gap-1.5' : 'gap-3 sm:gap-2'} sm:grid-cols-6`
        }`}
      >
        {CONTRACT_AGENT_PIPELINE_STEPS.map((step, idx) => {
          const vis = stepVisual(idx, activeStepIndex, status);
          const done = vis === 'done' || (vis === 'hold_final' && idx < 5);
          const current = vis === 'current';
          const err = vis === 'error';
          const holdLast = vis === 'hold_final' && idx === 5;
          const IconComponent = STEP_ICONS[idx] ?? Circle;

          let innerIcon: React.ReactNode;
          if (err) {
            innerIcon = <AlertCircle className={`${iconSz} text-destructive`} aria-hidden />;
          } else if (holdLast) {
            innerIcon = (
              <AlertCircle className={`${iconSz} text-amber-600 dark:text-amber-400`} aria-hidden />
            );
          } else if (done) {
            innerIcon = <Check className={`${iconSz} text-emerald-600 dark:text-emerald-400`} aria-hidden />;
          } else if (current) {
            innerIcon = <Loader2 className={`${iconSz} animate-spin text-primary`} aria-hidden />;
          } else {
            innerIcon = (
              <IconComponent className={`${iconSz} text-muted-foreground/45`} aria-hidden />
            );
          }

          const tooltip = `${step.label}${holdLast ? ' (on hold)' : ''} — ${step.purpose}`;

          return (
            <li
              key={step.id}
              title={tooltip}
              className={`flex flex-col items-center text-center ${
                compact
                  ? `flex-row gap-3 rounded-lg border px-3 py-2 transition-colors ${
                      current
                        ? 'border-primary/40 bg-primary/5'
                        : done || holdLast
                          ? 'border-border bg-card/40'
                          : 'border-transparent bg-transparent'
                    }`
                  : ''
              }`}
            >
              <div
                className={`flex shrink-0 items-center justify-center border-2 transition-all ${box} ${
                  err
                    ? 'border-destructive/50 bg-destructive/10'
                    : holdLast
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : current
                        ? `border-primary bg-primary/10 ${dense ? 'shadow-sm shadow-primary/10' : 'shadow-md shadow-primary/15'}`
                        : done
                          ? 'border-emerald-500/35 bg-emerald-500/10'
                          : 'border-border/80 bg-background/80'
                }`}
              >
                {innerIcon}
              </div>
              {!compact && (
                <span
                  className={`max-w-[5.5rem] leading-tight ${
                    current ? 'text-foreground font-semibold' : 'text-muted-foreground font-medium'
                  }`}
                  style={{ fontSize: dense ? '0.625rem' : '0.6875rem' }}
                >
                  {step.shortLabel}
                  {holdLast ? ' · hold' : ''}
                </span>
              )}
              {compact && (
                <div className="min-w-0 flex-1 text-left">
                  <div
                    className="text-foreground font-medium leading-tight"
                    style={{ fontSize: '0.8125rem' }}
                  >
                    {step.label}
                    {holdLast ? ' (on hold)' : ''}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
