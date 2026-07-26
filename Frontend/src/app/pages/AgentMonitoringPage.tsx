import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import {
  Search, FileText, Calculator, BarChart3, Activity,
  CheckCircle2, Clock, AlertCircle, Eye, ExternalLink,
  ChevronLeft, ChevronRight, Zap,
} from 'lucide-react';
import { Card } from '../components/ui-shared';
import { ContractAgentPipelineFlow } from '../components/ContractAgentPipelineFlow';
import {
  CONTRACT_AGENT_PIPELINE_EVENT,
  CONTRACT_AGENT_PIPELINE_STORAGE_KEY,
  readPipelineSnapshot,
  writePipelineSnapshot,
  agentPipelinePhaseToStepIndex,
  getExtractionPollState,
  type ContractAgentPipelineSnapshot,
  type PipelineRunStatus,
} from '../utils/contractAgentPipeline';
import {
  fetchContractById,
  fetchContractAgentStatus,
  fetchRecentActivity,
  type ContractAgentStatusResponse,
} from '../api/apiClient';
import type { ActivityApi } from '../api/dashboardAdapter';

interface AgentLog {
  id: string;
  agent: string;
  date: string;
  time: string;
  status: 'success' | 'warning' | 'error' | 'info';
  message: string;
}

interface AgentData {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'idle' | 'error';
  icon: any;
  iconBg: string;
  iconColor: string;
  skills: string[];
  tools: string[];
  trigger: string;
  path: string;
  logs: AgentLog[];
}

const agents: AgentData[] = [
  {
    id: 'contract-agent',
    name: 'Contract Agent',
    description:
      'PDF extraction, LLM term parsing, ingredient mapping, and structured persistence for review.',
    status: 'active',
    icon: FileText,
    iconBg: 'bg-blue-50 dark:bg-blue-900/20',
    iconColor: 'text-blue-600 dark:text-blue-400',
    skills: ['Extraction', 'LLM terms', 'Embeddings', 'Ingredient map', 'Term DB'],
    tools: ['Doc Intelligence', 'Azure OpenAI', 'Blob', 'PostgreSQL'],
    trigger: 'Contract upload or procurement sync — POST /contracts/upload or procurement-sync',
    path: '/contracts',
    logs: [],
  },
  {
    id: 'cost-model-agent',
    name: 'Cost Model Agent',
    description: 'Validates vendor cost models, pricing, and version history.',
    status: 'active',
    icon: Calculator,
    iconBg: 'bg-teal-50 dark:bg-teal-900/20',
    iconColor: 'text-teal-600 dark:text-teal-400',
    skills: ['Price Validation', 'Model Processing', 'Version Control', 'Data Normalization'],
    tools: ['Excel Parser', 'Validation Engine', 'Database Connector', 'Version Manager'],
    trigger: 'Triggered when a cost model is uploaded via /cost-models/upload or data is updated',
    path: '/cost-models',
    logs: [
      {
        id: 'm1',
        agent: 'Cost Model Agent',
        date: '2026-03-30',
        time: '10:15:33',
        status: 'success',
        message: 'Processed cost model v3.2 for Cargill - 245 SKUs validated'
      },
      {
        id: 'm2',
        agent: 'Cost Model Agent',
        date: '2026-03-30',
        time: '09:47:18',
        status: 'error',
        message: 'Validation failed: Pricing mismatch detected in Kerry cost model (5 items flagged)'
      },
      {
        id: 'm3',
        agent: 'Cost Model Agent',
        date: '2026-03-30',
        time: '08:22:55',
        status: 'success',
        message: 'Updated cost model version to 3.3 for ADM ingredients portfolio'
      },
      {
        id: 'm4',
        agent: 'Cost Model Agent',
        date: '2026-03-29',
        time: '15:41:29',
        status: 'warning',
        message: 'Price increase detected: 8 ingredients exceeded threshold variance'
      },
      {
        id: 'm5',
        agent: 'Cost Model Agent',
        date: '2026-03-29',
        time: '14:15:00',
        status: 'success',
        message: 'Cost Model Agent started successfully'
      }
    ]
  },
  {
    id: 'report-agent',
    name: 'Report & Insights Agent',
    description: 'Reports, insights, and alerts from validation and analytics.',
    status: 'active',
    icon: BarChart3,
    iconBg: 'bg-purple-50 dark:bg-purple-900/20',
    iconColor: 'text-purple-600 dark:text-purple-400',
    skills: ['Report Generation', 'Data Analysis', 'Alerting', 'Trend Detection'],
    tools: ['Analytics Engine', 'Report Builder', 'Chart Generator', 'Alert System'],
    trigger: 'Triggered daily at 6:00 AM or when validation thresholds are exceeded',
    path: '/analytics',
    logs: [
      {
        id: 'r1',
        agent: 'Report Agent',
        date: '2026-03-30',
        time: '11:05:42',
        status: 'success',
        message: 'Generated monthly cost savings report: $142K identified savings'
      },
      {
        id: 'r2',
        agent: 'Report Agent',
        date: '2026-03-30',
        time: '10:30:17',
        status: 'info',
        message: 'Trend analysis complete: 3 vendors showing upward price trends'
      },
      {
        id: 'r3',
        agent: 'Report Agent',
        date: '2026-03-30',
        time: '09:15:28',
        status: 'warning',
        message: 'Alert triggered: 2 critical validation failures require immediate review'
      },
      {
        id: 'r4',
        agent: 'Report Agent',
        date: '2026-03-30',
        time: '06:00:05',
        status: 'success',
        message: 'Daily automated report generated and sent to stakeholders'
      },
      {
        id: 'r5',
        agent: 'Report Agent',
        date: '2026-03-29',
        time: '14:30:00',
        status: 'success',
        message: 'Report Agent initialized successfully'
      }
    ]
  }
];

const statusConfig = {
  active: {
    label: 'Active',
    color: 'bg-success text-white',
    icon: CheckCircle2
  },
  idle: {
    label: 'Idle',
    color: 'bg-warning text-white',
    icon: Clock
  },
  error: {
    label: 'Error',
    color: 'bg-danger text-white',
    icon: AlertCircle
  }
};

const logStatusConfig = {
  success: {
    color: 'text-success',
    bg: 'bg-success/10',
    label: 'Success'
  },
  warning: {
    color: 'text-warning',
    bg: 'bg-warning/10',
    label: 'Warning'
  },
  error: {
    color: 'text-danger',
    bg: 'bg-danger/10',
    label: 'Error'
  },
  info: {
    color: 'text-info',
    bg: 'bg-info/10',
    label: 'Info'
  }
};

const GRAPH_STEP_LABELS: Record<string, string> = {
  analyze_policy: 'Analyzed extraction policy',
  llm_policy: 'LLM policy decision',
  llm_policy_skipped: 'LLM policy skipped',
  llm_policy_fallback: 'LLM policy fallback',
  cross_check_header: 'Header cross-check',
  record_hitl: 'Recorded HITL pause',
  run_extraction: 'Ran term and ingredient extraction',
};

function formatGraphStepLabel(step: string): string {
  return GRAPH_STEP_LABELS[step] ?? step.replace(/_/g, ' ');
}

function inferActivityStatus(text: string): AgentLog['status'] {
  const t = text.toLowerCase();
  if (/\bon hold\b|incomplete|paused for review/i.test(t)) return 'warning';
  if (/\bfail|\berror\b/i.test(t)) return 'error';
  if (/extracted|completed|processed/i.test(t)) return 'success';
  return 'info';
}

function parseActivityDate(row: ActivityApi): Date | null {
  if (row.created_at) {
    const d = new Date(row.created_at);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

const LOGS_PAGE_SIZE = 10;

type ContractLogRow =
  | {
      key: string;
      kind: 'phase';
      liveDateStr: string;
      liveTimeStr: string;
      phase: string;
      contractStatus: string | null | undefined;
    }
  | {
      key: string;
      kind: 'trace';
      liveDateStr: string;
      liveTimeStr: string;
      step: string;
    }
  | {
      key: string;
      kind: 'warning';
      liveDateStr: string;
      liveTimeStr: string;
      text: string;
    }
  | { key: string; kind: 'activity'; activity: ActivityApi };

function mapSnapshotToFlowStatus(s: ContractAgentPipelineSnapshot | null): {
  activeStepIndex: number;
  status: PipelineRunStatus;
} {
  if (!s || s.status === 'idle' || s.activeStepIndex < 0) {
    return { activeStepIndex: -1, status: 'idle' };
  }
  return { activeStepIndex: s.activeStepIndex, status: s.status };
}

export function AgentMonitoringPage() {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [pipelineSnapshot, setPipelineSnapshot] = useState<ContractAgentPipelineSnapshot | null>(
    () => readPipelineSnapshot()
  );
  const [contractActivity, setContractActivity] = useState<ActivityApi[]>([]);
  const [contractAgentStatus, setContractAgentStatus] = useState<ContractAgentStatusResponse | null>(
    null
  );
  const [contractAgentStatusAt, setContractAgentStatusAt] = useState<number | null>(null);
  const [contractAgentStatusError, setContractAgentStatusError] = useState(false);
  const [logPageIndex, setLogPageIndex] = useState(0);

  const traceContractId = useMemo(() => {
    const fromPipeline = pipelineSnapshot?.contractId;
    if (fromPipeline) return fromPipeline;
    const hit = contractActivity.find((r) => r.entity_id);
    return hit?.entity_id ?? null;
  }, [pipelineSnapshot?.contractId, contractActivity]);

  const refreshPipeline = useCallback(() => {
    setPipelineSnapshot(readPipelineSnapshot());
  }, []);

  useEffect(() => {
    refreshPipeline();
    const onPipeline = (e: Event) => {
      const ce = e as CustomEvent<ContractAgentPipelineSnapshot>;
      if (ce.detail) setPipelineSnapshot(ce.detail);
      else refreshPipeline();
    };
    /** Other tabs update `localStorage` — this tab does not receive CustomEvent from them. */
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CONTRACT_AGENT_PIPELINE_STORAGE_KEY || e.storageArea !== localStorage) return;
      refreshPipeline();
    };
    window.addEventListener(CONTRACT_AGENT_PIPELINE_EVENT, onPipeline);
    window.addEventListener('storage', onStorage);
    const t = window.setInterval(refreshPipeline, 2500);
    const onVis = () => refreshPipeline();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener(CONTRACT_AGENT_PIPELINE_EVENT, onPipeline);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshPipeline]);

  /** While a contract is extracting, align the stepper with GET /contracts/{id} ``agent_pipeline_phase``. */
  useEffect(() => {
    const cid = pipelineSnapshot?.contractId;
    const runStatus = pipelineSnapshot?.status;
    if (!cid || runStatus !== 'running') return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        const c = await fetchContractById(cid);
        if (!c || cancelled) return;
        const base = readPipelineSnapshot();
        if (!base?.contractId || base.contractId !== cid || base.status !== 'running') return;
        const meta = c.contract_metadata || {};
        const phase =
          typeof meta.agent_pipeline_phase === 'string' ? meta.agent_pipeline_phase : '';
        const step = agentPipelinePhaseToStepIndex(phase);
        const settled = getExtractionPollState(c);
        if (settled === 'running') {
          writePipelineSnapshot({
            ...base,
            updatedAt: Date.now(),
            activeStepIndex: step,
            status: 'running',
          });
        } else if (settled === 'hitl_pending') {
          writePipelineSnapshot({
            ...base,
            updatedAt: Date.now(),
            activeStepIndex: step,
            status: 'hitl',
            message:
              'Paused for agent review — open the contract to confirm vendor/dates, then continue extraction.',
          });
        } else if (settled === 'complete') {
          writePipelineSnapshot({
            ...base,
            updatedAt: Date.now(),
            activeStepIndex: 5,
            status: c.status === 'On Hold' ? 'hold' : 'complete',
            contractTitle: base.contractTitle ?? c.title,
            extractionHold: c.status === 'On Hold',
          });
        } else {
          writePipelineSnapshot({
            ...base,
            updatedAt: Date.now(),
            activeStepIndex: step,
            status: 'error',
            message:
              typeof meta.agent_pipeline_error === 'string'
                ? meta.agent_pipeline_error
                : 'Extraction failed',
          });
        }
      } catch {
        /* ignore */
      }
    };
    tick();
    const id = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [pipelineSnapshot?.contractId, pipelineSnapshot?.status]);

  useEffect(() => {
    let cancelled = false;
    fetchRecentActivity(100, { entity_type: 'contract' })
      .then((rows) => {
        if (cancelled) return;
        setContractActivity(rows);
      })
      .catch(() => {
        if (!cancelled) setContractActivity([]);
      });
    return () => {
      cancelled = true;
    };
  }, [pipelineSnapshot?.updatedAt]);

  /** LangGraph trace + phase from GET /contracts/{id}/agent/status (contract scoped). */
  useEffect(() => {
    if (selectedAgentId !== 'contract-agent' || !traceContractId) {
      setContractAgentStatus(null);
      setContractAgentStatusAt(null);
      setContractAgentStatusError(false);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const s = await fetchContractAgentStatus(traceContractId);
        if (!cancelled) {
          setContractAgentStatus(s);
          setContractAgentStatusAt(Date.now());
          setContractAgentStatusError(false);
        }
      } catch {
        if (!cancelled) {
          setContractAgentStatus(null);
          setContractAgentStatusAt(null);
          setContractAgentStatusError(true);
        }
      }
    };
    tick();
    const id = window.setInterval(tick, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [selectedAgentId, traceContractId]);

  useEffect(() => {
    setLogPageIndex(0);
  }, [selectedAgentId]);

  const selectedAgent = selectedAgentId ? agents.find(a => a.id === selectedAgentId) : null;
  const flow = mapSnapshotToFlowStatus(pipelineSnapshot);

  const liveRef = contractAgentStatusAt ? new Date(contractAgentStatusAt) : null;
  const liveDateStr =
    liveRef && !Number.isNaN(liveRef.getTime())
      ? liveRef.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : '—';
  const liveTimeStr =
    liveRef && !Number.isNaN(liveRef.getTime())
      ? liveRef.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '—';

  const contractLogRowsAll = useMemo((): ContractLogRow[] => {
    const rows: ContractLogRow[] = [];
    if (contractAgentStatus && traceContractId) {
      if (contractAgentStatus.agent_pipeline_phase) {
        rows.push({
          key: 'agent-phase',
          kind: 'phase',
          liveDateStr,
          liveTimeStr,
          phase: contractAgentStatus.agent_pipeline_phase,
          contractStatus: contractAgentStatus.contract_status,
        });
      }
      contractAgentStatus.agent_graph_trace.forEach((step, i) => {
        rows.push({
          key: `trace-${i}-${step}`,
          kind: 'trace',
          liveDateStr,
          liveTimeStr,
          step,
        });
      });
      contractAgentStatus.agent_cross_check_warnings.forEach((w, i) => {
        rows.push({
          key: `cc-${i}`,
          kind: 'warning',
          liveDateStr,
          liveTimeStr,
          text: w,
        });
      });
    }
    for (const a of contractActivity) {
      rows.push({ key: `act-${a.id}`, kind: 'activity', activity: a });
    }
    return rows;
  }, [contractAgentStatus, traceContractId, contractActivity, liveDateStr, liveTimeStr]);

  const totalLogRows =
    selectedAgent?.id === 'contract-agent'
      ? contractLogRowsAll.length
      : selectedAgent
        ? selectedAgent.logs.length
        : 0;

  const totalLogPages = totalLogRows === 0 ? 0 : Math.ceil(totalLogRows / LOGS_PAGE_SIZE);

  useEffect(() => {
    if (totalLogPages === 0) {
      setLogPageIndex(0);
      return;
    }
    setLogPageIndex((p) => Math.min(p, Math.max(0, totalLogPages - 1)));
  }, [totalLogPages]);

  const pagedContractRows = useMemo(() => {
    if (selectedAgent?.id !== 'contract-agent') return [];
    const start = logPageIndex * LOGS_PAGE_SIZE;
    return contractLogRowsAll.slice(start, start + LOGS_PAGE_SIZE);
  }, [selectedAgent?.id, contractLogRowsAll, logPageIndex]);

  const pagedOtherAgentLogs = useMemo(() => {
    if (!selectedAgent || selectedAgent.id === 'contract-agent') return [];
    const start = logPageIndex * LOGS_PAGE_SIZE;
    return selectedAgent.logs.slice(start, start + LOGS_PAGE_SIZE);
  }, [selectedAgent, logPageIndex]);

  const logRangeStart = totalLogRows === 0 ? 0 : logPageIndex * LOGS_PAGE_SIZE + 1;
  const logRangeEnd = totalLogRows === 0 ? 0 : Math.min((logPageIndex + 1) * LOGS_PAGE_SIZE, totalLogRows);

  const handleViewLogs = (agentId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedAgentId(agentId === selectedAgentId ? null : agentId);
  };

  const handleAgentClick = (path: string) => {
    navigate(path);
  };

  return (
    <div className="space-y-6">
      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search agents, rules, data..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-12 pr-4 py-3 bg-card border border-border rounded-xl text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
          style={{ fontSize: '0.9375rem' }}
        />
      </div>

      {/* System Status Banner */}
      <Card className="p-4 border-l-4 border-l-success shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-success/10">
              <Activity className="w-5 h-5 text-success" />
            </div>
            <div>
              <h3 className="text-foreground font-semibold" style={{ fontSize: '0.9375rem' }}>
                All Agents Active
              </h3>
              <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                System health: 100%
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-success/10 rounded-full">
            <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
            <span className="text-success font-medium" style={{ fontSize: '0.8125rem' }}>
              Operational
            </span>
          </div>
        </div>
      </Card>

      {/* Agent Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {agents.map((agent) => {
          const Icon = agent.icon;
          const StatusIcon = statusConfig[agent.status].icon;
          const isSelected = selectedAgentId === agent.id;
          
          return (
            <Card
              key={agent.id}
              className={`group relative overflow-hidden transition-all duration-300 cursor-pointer ${
                isSelected ? 'ring-2 ring-primary shadow-lg' : 'hover:shadow-lg'
              }`}
            >
              <div className="space-y-3 p-4">
                {/* Header + summary */}
                <div className="flex gap-3">
                  <button
                    type="button"
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${agent.iconBg} transition-transform duration-300 group-hover:scale-105`}
                    onClick={() => handleAgentClick(agent.path)}
                    aria-label={`Open ${agent.name}`}
                  >
                    <Icon className={`h-5 w-5 ${agent.iconColor}`} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        className="min-w-0 flex-1 cursor-pointer text-left"
                        onClick={() => handleAgentClick(agent.path)}
                      >
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-foreground font-semibold leading-tight" style={{ fontSize: '0.9375rem' }}>
                            {agent.name}
                          </h3>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                        </div>
                        <p
                          className="mt-1 line-clamp-2 text-muted-foreground"
                          style={{ fontSize: '0.75rem', lineHeight: 1.45 }}
                          title={agent.description}
                        >
                          {agent.description}
                        </p>
                      </button>
                      <div
                        className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 ${statusConfig[agent.status].color}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        <span style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.02em' }}>
                          {statusConfig[agent.status].label}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Skills + tools — dense chip rows */}
                <div className="grid gap-2.5 border-t border-border/60 pt-3">
                  <div>
                    <p
                      className="mb-1 text-muted-foreground"
                      style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.06em' }}
                    >
                      SKILLS
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {agent.skills.map((skill, idx) => (
                        <span
                          key={idx}
                          className="rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-primary"
                          style={{ fontSize: '0.6875rem', fontWeight: 500 }}
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p
                      className="mb-1 text-muted-foreground"
                      style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.06em' }}
                    >
                      TOOLS
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {agent.tools.map((tool, idx) => (
                        <span
                          key={idx}
                          className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-foreground"
                          style={{ fontSize: '0.6875rem', fontWeight: 500 }}
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 rounded-lg border border-border/70 bg-muted/25 px-2.5 py-2">
                  <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" aria-hidden />
                  <div className="min-w-0">
                    <p
                      className="text-muted-foreground"
                      style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.06em' }}
                    >
                      TRIGGER
                    </p>
                    <p
                      className="mt-0.5 line-clamp-2 text-muted-foreground"
                      style={{ fontSize: '0.75rem', lineHeight: 1.4 }}
                      title={agent.trigger}
                    >
                      {agent.trigger}
                    </p>
                  </div>
                </div>

                {agent.id === 'contract-agent' && (
                  <div className="space-y-1.5">
                    <ContractAgentPipelineFlow
                      activeStepIndex={flow.activeStepIndex}
                      status={flow.status}
                      compact={false}
                      dense
                    />
                    {pipelineSnapshot && pipelineSnapshot.status !== 'idle' && pipelineSnapshot.updatedAt > 0 && (
                      <p className="text-muted-foreground" style={{ fontSize: '0.625rem', lineHeight: 1.4 }}>
                        Last run:{' '}
                        {pipelineSnapshot.source === 'procurement'
                          ? 'Procurement connector'
                          : pipelineSnapshot.source === 'web'
                            ? 'Browser upload'
                            : 'System'}
                        {pipelineSnapshot.contractId ? (
                          <>
                            {' · '}
                            <button
                              type="button"
                              className="text-primary underline-offset-2 hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/contracts/${pipelineSnapshot.contractId}`);
                              }}
                            >
                              Open contract
                            </button>
                          </>
                        ) : null}
                        {pipelineSnapshot.message ? ` · ${pipelineSnapshot.message.slice(0, 120)}${pipelineSnapshot.message.length > 120 ? '…' : ''}` : ''}
                      </p>
                    )}
                  </div>
                )}

                {/* View Logs Button */}
                <button
                  onClick={(e) => handleViewLogs(agent.id, e)}
                  className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 font-medium transition-colors ${
                    isSelected
                      ? 'bg-primary text-white hover:bg-primary-dark'
                      : 'bg-muted text-foreground hover:bg-border'
                  }`}
                  style={{ fontSize: '0.8125rem' }}
                >
                  <Eye className="w-4 h-4" />
                  {isSelected ? 'Hide Logs' : 'View Logs'}
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Logs Display Section */}
      {selectedAgent && (
        <Card className="overflow-hidden shadow-lg animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="px-5 py-4 bg-gradient-to-r from-primary/5 to-primary/10 border-b border-border">
            <h3 className="text-foreground font-semibold flex items-center gap-2" style={{ fontSize: '1rem' }}>
              <Activity className="w-5 h-5 text-primary" />
              Agent Logs - {selectedAgent.name}
            </h3>
          </div>
          
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted/50 border-b border-border">
                <tr>
                  <th className="px-5 py-3 text-left text-muted-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                    Agent
                  </th>
                  <th className="px-5 py-3 text-left text-muted-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                    Date
                  </th>
                  <th className="px-5 py-3 text-left text-muted-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                    Time
                  </th>
                  <th className="px-5 py-3 text-left text-muted-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                    Status
                  </th>
                  <th className="px-5 py-3 text-left text-muted-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                    Message
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {selectedAgent.id === 'contract-agent' &&
                  pagedContractRows.map((r) => {
                    if (r.kind === 'phase') {
                      return (
                        <tr key={r.key} className="hover:bg-muted/30 transition-colors">
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            Contract Agent
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveDateStr}
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveTimeStr}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex items-center px-2 py-1 rounded-md ${logStatusConfig.info.bg} ${logStatusConfig.info.color}`}
                              style={{ fontSize: '0.75rem', fontWeight: 600 }}
                            >
                              Phase
                            </span>
                          </td>
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            Pipeline phase: {r.phase}
                            {r.contractStatus ? ` · Contract status: ${r.contractStatus}` : ''}
                          </td>
                        </tr>
                      );
                    }
                    if (r.kind === 'trace') {
                      const st = logStatusConfig.info;
                      return (
                        <tr key={r.key} className="hover:bg-muted/30 transition-colors">
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            Contract Agent
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveDateStr}
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveTimeStr}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex items-center px-2 py-1 rounded-md ${st.bg} ${st.color}`}
                              style={{ fontSize: '0.75rem', fontWeight: 600 }}
                            >
                              Pipeline
                            </span>
                          </td>
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            {formatGraphStepLabel(r.step)}
                          </td>
                        </tr>
                      );
                    }
                    if (r.kind === 'warning') {
                      const st = logStatusConfig.warning;
                      return (
                        <tr key={r.key} className="hover:bg-muted/30 transition-colors">
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            Contract Agent
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveDateStr}
                          </td>
                          <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.liveTimeStr}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex items-center px-2 py-1 rounded-md ${st.bg} ${st.color}`}
                              style={{ fontSize: '0.75rem', fontWeight: 600 }}
                            >
                              Cross-check
                            </span>
                          </td>
                          <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                            {r.text}
                          </td>
                        </tr>
                      );
                    }
                    const row = r.activity;
                    const d = parseActivityDate(row);
                    const dateStr = d
                      ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
                      : '—';
                    const timeStr = d
                      ? d.toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : row.time;
                    const rowStatus = inferActivityStatus(row.text);
                    const st = logStatusConfig[rowStatus];
                    return (
                      <tr key={r.key} className="hover:bg-muted/30 transition-colors">
                        <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          Contract Agent
                        </td>
                        <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          {dateStr}
                        </td>
                        <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          {timeStr}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-md ${st.bg} ${st.color}`}
                            style={{ fontSize: '0.75rem', fontWeight: 600 }}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          {row.text}
                          {row.user && row.user !== 'System' ? ` · ${row.user}` : ''}
                        </td>
                      </tr>
                    );
                  })}
                {selectedAgent.id !== 'contract-agent' &&
                  pagedOtherAgentLogs.map((log) => {
                    const statusCfg = logStatusConfig[log.status];
                    return (
                      <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          {log.agent}
                        </td>
                        <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          {log.date}
                        </td>
                        <td className="px-5 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          {log.time}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-md ${statusCfg.bg} ${statusCfg.color}`}
                            style={{ fontSize: '0.75rem', fontWeight: 600 }}
                          >
                            {statusCfg.label}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          {log.message}
                        </td>
                      </tr>
                    );
                  })}
                {selectedAgent.id === 'contract-agent' &&
                  contractLogRowsAll.length === 0 &&
                  !contractAgentStatus &&
                  !contractAgentStatusError &&
                  traceContractId && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-8 text-center text-muted-foreground"
                        style={{ fontSize: '0.875rem' }}
                      >
                        Loading pipeline status…
                      </td>
                    </tr>
                  )}
                {selectedAgent.id === 'contract-agent' &&
                  contractLogRowsAll.length === 0 &&
                  contractAgentStatusError &&
                  traceContractId && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-8 text-center text-muted-foreground"
                        style={{ fontSize: '0.875rem' }}
                      >
                        Could not load pipeline status. Check that you are signed in and the API is reachable.
                      </td>
                    </tr>
                  )}
                {selectedAgent.id === 'contract-agent' &&
                  contractLogRowsAll.length === 0 &&
                  !contractAgentStatus &&
                  !traceContractId && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-8 text-center text-muted-foreground"
                        style={{ fontSize: '0.875rem' }}
                      >
                        No contract agent activity yet. Upload or sync a contract to see logs here.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
          {totalLogRows > 0 && totalLogPages > 0 && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-5 py-3 border-t border-border bg-muted/20">
              <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                Showing {logRangeStart}–{logRangeEnd} of {totalLogRows}
              </p>
              <div className="flex items-center justify-center gap-1">
                <button
                  type="button"
                  disabled={logPageIndex <= 0}
                  onClick={() => setLogPageIndex((p) => Math.max(0, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-foreground text-sm font-medium disabled:opacity-40 disabled:pointer-events-none hover:bg-muted/80 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                <span className="px-3 text-foreground tabular-nums" style={{ fontSize: '0.8125rem' }}>
                  Page {logPageIndex + 1} of {totalLogPages}
                </span>
                <button
                  type="button"
                  disabled={logPageIndex >= totalLogPages - 1}
                  onClick={() => setLogPageIndex((p) => Math.min(totalLogPages - 1, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-foreground text-sm font-medium disabled:opacity-40 disabled:pointer-events-none hover:bg-muted/80 transition-colors"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
