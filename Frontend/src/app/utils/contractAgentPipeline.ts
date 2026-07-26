/**
 * Contract Agent ingestion pipeline — shared labels, storage, and cross-page events.
 * Used by Contract upload/sync (emit) and Agent monitoring (display).
 *
 * **Storage:** Uses `localStorage` (not `sessionStorage`) so the same pipeline state is visible
 * across browser tabs — e.g. upload in one tab and Agent Monitoring in another.
 */

export const CONTRACT_AGENT_PIPELINE_STORAGE_KEY = 'contract_agent_pipeline_v1';

export const CONTRACT_AGENT_PIPELINE_EVENT = 'contract-agent-pipeline';

export type ContractPipelineSource = 'web' | 'procurement' | 'system';

export interface ContractAgentPipelineStep {
  id: string;
  label: string;
  /** Short label for compact / stepper UI */
  shortLabel: string;
  purpose: string;
}

/** Ordered stages shown on Agent monitoring and during upload progress. */
export const CONTRACT_AGENT_PIPELINE_STEPS: ContractAgentPipelineStep[] = [
  {
    id: 'uploaded',
    label: 'Contract uploaded',
    shortLabel: 'Upload',
    purpose:
      'Accept the PDF (manual upload or procurement connector), create the contract row, and persist the document to storage.',
  },
  {
    id: 'extraction',
    label: 'Extraction running',
    shortLabel: 'Extract',
    purpose:
      'Run document intelligence: OCR, tables, and full text so downstream LLM and embeddings have clean input.',
  },
  {
    id: 'reeval',
    label: 'Re-evaluating',
    shortLabel: 'Parse',
    purpose:
      'Parse terms and ingredients with Azure OpenAI; apply Materials validation and optional retries until data is coherent.',
  },
  {
    id: 'terms',
    label: 'Saving extracted terms',
    shortLabel: 'Terms',
    purpose:
      'Write contract clauses, categories, and citations to structured term rows for HITL review.',
  },
  {
    id: 'ingredients',
    label: 'Saving extracted ingredients',
    shortLabel: 'Lines',
    purpose:
      'Persist priced lines, MOQ, cadence rules, and run ingredient mapping / vendor source sync.',
  },
  {
    id: 'complete',
    label: 'Complete',
    shortLabel: 'Done',
    purpose:
      'Finish the job: contract Pending Review or On Hold; notifications and review queue updated.',
  },
];

export type PipelineRunStatus =
  | 'idle'
  | 'running'
  | 'complete'
  | 'error'
  | 'hold'
  /** Backend paused for agent HITL (cross-check or LLM policy) before full extraction */
  | 'hitl';

export interface ContractAgentPipelineSnapshot {
  updatedAt: number;
  source: ContractPipelineSource;
  /** 0..5 matching CONTRACT_AGENT_PIPELINE_STEPS */
  activeStepIndex: number;
  status: PipelineRunStatus;
  contractId?: string;
  contractTitle?: string;
  message?: string;
  extractionHold?: boolean;
}

export function readPipelineSnapshot(): ContractAgentPipelineSnapshot | null {
  try {
    let raw = localStorage.getItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY);
    if (!raw) {
      raw = sessionStorage.getItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY);
      if (raw) {
        try {
          localStorage.setItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY, raw);
        } catch {
          /* quota / private mode */
        }
      }
    }
    if (!raw) return null;
    const p = JSON.parse(raw) as ContractAgentPipelineSnapshot;
    if (typeof p.updatedAt !== 'number' || typeof p.activeStepIndex !== 'number') return null;
    return p;
  } catch {
    return null;
  }
}

export function writePipelineSnapshot(s: ContractAgentPipelineSnapshot): void {
  try {
    const payload = JSON.stringify(s);
    localStorage.setItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY, payload);
    try {
      sessionStorage.removeItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  } catch {
    /* quota / private mode */
  }
  window.dispatchEvent(
    new CustomEvent<ContractAgentPipelineSnapshot>(CONTRACT_AGENT_PIPELINE_EVENT, { detail: s })
  );
}

/** Human-readable short stage for list/detail (matches ``agent_pipeline_phase``). */
export function agentPipelinePhaseToShortLabel(phase: string | undefined | null): string {
  const p = (phase || '').toLowerCase();
  if (p === 'failed') return 'Failed';
  const idx = agentPipelinePhaseToStepIndex(phase);
  return CONTRACT_AGENT_PIPELINE_STEPS[idx]?.shortLabel ?? 'Processing';
}

/** Longer label for banners and tooltips. */
export function agentPipelinePhaseToLabel(phase: string | undefined | null): string {
  const p = (phase || '').toLowerCase();
  if (p === 'failed') return 'Extraction failed';
  const idx = agentPipelinePhaseToStepIndex(phase);
  return CONTRACT_AGENT_PIPELINE_STEPS[idx]?.label ?? 'Processing';
}

/** Maps backend ``contract_metadata.agent_pipeline_phase`` to ``CONTRACT_AGENT_PIPELINE_STEPS`` index (0–5). */
export function agentPipelinePhaseToStepIndex(phase: string | undefined | null): number {
  switch ((phase || '').toLowerCase()) {
    case 'queued':
    case 'uploaded':
      return 0;
    case 'extraction_running':
      return 1;
    case 'reevaluating':
      return 2;
    case 'saving_terms':
      return 3;
    case 'saving_ingredients':
      return 4;
    case 'complete':
    case 'failed':
      return 5;
    default:
      return 0;
  }
}

/**
 * Whether GET /contracts/{id} shows a finished extraction, active job, failure, or agent HITL pause.
 * `hitl_pending` = contract row is waiting for human confirmation before full extraction (PDF stored, no terms yet).
 */
export function getExtractionPollState(contract: {
  status: string;
  contract_metadata?: Record<string, unknown> | null;
}): 'running' | 'complete' | 'failed' | 'hitl_pending' {
  const meta = contract.contract_metadata || {};
  const phase = typeof meta.agent_pipeline_phase === 'string' ? meta.agent_pipeline_phase : '';
  if (phase === 'failed') return 'failed';
  // LangGraph paused for HITL — not safe to treat as extraction complete
  const hitl = meta.agent_hitl;
  if (hitl && typeof hitl === 'object' && contract.status === 'Pending Review') {
    return 'hitl_pending';
  }
  // Row still AI Processing while phase may already be `complete` (e.g. post-parse validation tail).
  if (contract.status === 'AI Processing') return 'running';
  if (phase === 'complete') return 'complete';
  if (contract.status !== 'AI Processing') return 'complete';
  return 'running';
}

/** Whether the contract list should offer the agent pipeline hover panel. */
export function contractAgentHoverVisible(contract: {
  status: string;
  contract_metadata?: Record<string, unknown> | null;
}): boolean {
  if (contract.status === 'On Hold') return true;
  return getExtractionPollState(contract) !== 'complete';
}

/**
 * Backend sets ``contract_metadata.agent_pipeline_phase`` to ``complete`` when ingestion
 * finishes successfully. While the row is still ``AI Processing``, the list shows live progress instead.
 */
export function contractAgentPipelineFinishedSuccess(contract: {
  status: string;
  contract_metadata?: Record<string, unknown> | null;
}): boolean {
  if (contract.status === 'AI Processing') return false;
  const phase =
    typeof contract.contract_metadata?.agent_pipeline_phase === 'string'
      ? contract.contract_metadata.agent_pipeline_phase.toLowerCase()
      : '';
  return phase === 'complete';
}

export function clearPipelineSnapshot(): void {
  try {
    localStorage.removeItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY);
    sessionStorage.removeItem(CONTRACT_AGENT_PIPELINE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(
    new CustomEvent<ContractAgentPipelineSnapshot>(CONTRACT_AGENT_PIPELINE_EVENT, {
      detail: {
        updatedAt: Date.now(),
        source: 'system',
        activeStepIndex: -1,
        status: 'idle',
      },
    })
  );
}
