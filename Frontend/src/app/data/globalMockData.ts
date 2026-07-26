// ═══════════════════════════════════════════
// GLOBAL MOCK DATA STORE
// Single source of truth for all screens
// ═══════════════════════════════════════════

/** Integration connector card (mock); supports all UI states used on Connectors page */
export type MockConnector = {
  id: string;
  name: string;
  provider: string;
  purpose?: string;
  category: string;
  status: 'Connected' | 'Syncing' | 'Disconnected' | 'Error';
  lastSync: string;
  recordsSynced: number;
  totalRecords?: number;
  syncDirection: string;
  additionalInfo?: string;
  miniLog?: string[];
};

export const GLOBAL_MOCK_DATA = {
  // VENDOR
  vendor: {
    name: "NutriSource GmbH",
    vendorId: "V-0041",
    risk: "Medium" as const,
  },

  // CONTRACTS
  contractA: {
    name: "NutriSource Supply Agreement 2025",
    type: "BOM" as const,
    status: "Validated" as const,
    startDate: "Jan 1 2025",
    endDate: "Dec 31 2025",
    aiConfidence: 91,
  },
  contractB: {
    name: "NutriSource Product Contract Q2",
    type: "Product" as const,
    status: "Extracted" as const,
    startDate: "Apr 1 2025",
    endDate: "Sep 30 2025",
    aiConfidence: null,
  },

  // PRODUCT
  product: {
    name: "Protein Bar – Chocolate Fudge 60g",
    sku: "PB-CF-060",
    category: "Nutrition Bars",
  },

  // BOM TREE
  bomTree: {
    product: {
      name: "Protein Bar – Chocolate Fudge 60g",
      sku: "PB-CF-060",
      category: "Nutrition Bars",
      totalCost: 2.34,
    },
    subproducts: [
      {
        id: "sub-001",
        name: "Chocolate Coating",
        cost: 0.42,
        percentage: 18,
        rawMaterials: [
          {
            id: "rm-001",
            name: "Cocoa Butter",
            cost: 0.18,
            quantity: 500,
            unit: "g per case",
            contractRef: "CEI-2201",
          },
          {
            id: "rm-002",
            name: "Dark Chocolate Chips",
            cost: 0.24,
            quantity: 300,
            unit: "g per case",
            contractRef: "CEI-2202",
          },
        ],
      },
      {
        id: "sub-002",
        name: "Protein Blend",
        cost: 0.89,
        percentage: 38,
        rawMaterials: [
          {
            id: "rm-003",
            name: "Whey Protein Isolate",
            cost: 0.54,
            quantity: 800,
            unit: "g per case",
            contractRef: "CEI-2203",
          },
          {
            id: "rm-004",
            name: "Pea Protein",
            cost: 0.35,
            quantity: 400,
            unit: "g per case",
            contractRef: "CEI-2204",
          },
        ],
      },
    ],
  },

  // COST MODEL
  costModel: {
    version: "v2.1",
    previousVersion: "v2.0",
    totalCost: 2.34,
    previousCost: 2.19,
    delta: 0.15,
    deltaPercent: 6.8,
    status: "Pending Validation" as const,
    breakdown: {
      ingredients: 1.31,
      ingredientsPercent: 56,
      manufacturing: 0.62,
      manufacturingPercent: 26,
      freight: 0.29,
      freightPercent: 12,
      delivered: 2.63,
    },
    lastUpdatedBy: "Cost Intelligence Agent",
    lastUpdatedTime: "14 min ago",
  },

  // VALIDATION
  validation: {
    score: 87,
    maxScore: 100,
    totalChecks: 94,
    passed: 89,
    discrepancies: 5,
  },

  // IMPACT SIMULATION
  impactSimulation: {
    ingredient: "Whey Protein Isolate",
    delta: 0.05,
    productsAffected: 7,
    contractsAffected: 3,
    maxMarginImpact: -2.3,
  },

  // AGENTS
  agents: [
    {
      id: "agent-001",
      name: "Contract Agent",
      description: "Extracts contract terms, BOM lines, and pricing from uploaded or synced contracts",
      skills: ["extraction", "BOM parsing", "contract matching", "date detection", "term classification"],
      status: "Active" as const,
      autonomyMode: "Autonomous" as const,
      lastRun: "14 min ago",
      triggerType: "Event-driven" as const,
      autoTrigger: true,
      trigger: "On contract upload or connector sync",
      endpoint: "POST /api/agents/contract/run",
      toolConnections: ["SAP Ariba API", "Azure Doc Intelligence", "PostgreSQL", "Connector Service"],
      pipelineSteps: [
        "Receive contract (PDF or API)",
        "Extract: terms, dates, BOM lines, prices",
        "Match BOM lines to master raw materials",
        "Auto-add unmatched items to raw materials master",
        "Trigger Validation Agent"
      ],
    },
    {
      id: "agent-002",
      name: "Validation Agent",
      description: "Validates cost model line items against extracted contract terms and pricing rules",
      skills: ["price validation", "ROC checking", "term compliance", "discrepancy flagging"],
      status: "Idle" as const,
      autonomyMode: "Assisted" as const,
      lastRun: "2h ago",
      triggerType: "Manual" as const,
      autoTrigger: true,
      trigger: "On contract extraction complete",
      endpoint: "POST /api/agents/validation/run",
      toolConnections: ["Validation Engine", "PostgreSQL", "Notification Service"],
    },
    {
      id: "agent-003",
      name: "Cost Intelligence Agent",
      description: "Builds, compares, and versions cost models. Runs impact simulations on cost changes",
      skills: ["cost modeling", "version comparison", "BOM costing", "impact simulation", "trend analysis"],
      status: "Running" as const,
      autonomyMode: "Autonomous" as const,
      lastRun: "Now (running)",
      triggerType: "Scheduled" as const,
      autoTrigger: true,
      currentTask: "Processing cost model v2.1...",
      progress: 68,
      trigger: "On validation complete or manual trigger",
      endpoint: "POST /api/agents/cost-intelligence/run",
      toolConnections: ["Cost Model Engine", "BOM Service", "Impact Calculator", "PostgreSQL"],
    },
    {
      id: "agent-004",
      name: "Invoice Extraction Agent",
      description: "Extracts line items from supplier invoices and reconciles against active cost models",
      skills: ["invoice parsing", "line item extraction", "cost model reconciliation", "discrepancy detection"],
      status: "Idle" as const,
      autonomyMode: "Manual" as const,
      lastRun: "1 day ago",
      triggerType: "Manual" as const,
      autoTrigger: false,
      trigger: "On invoice upload or email receipt",
      endpoint: "POST /api/agents/invoice/run",
      toolConnections: ["Azure Doc Intelligence", "Invoice Parser", "Cost Model Engine", "PostgreSQL"],
    },
  ],

  // CONNECTORS
  connectors: [
    {
      id: "conn-001",
      name: "SAP Ariba",
      provider: "SAP",
      purpose: "Contract data feed",
      category: "CONTRACT SOURCES",
      status: "Connected",
      lastSync: "23 min ago",
      recordsSynced: 142,
      syncDirection: "Inbound",
      miniLog: [
        "Mar 28, 09:14 — 142 contract records synced",
        "Mar 27, 09:01 — 138 records",
        "Mar 26, 08:55 — 145 records"
      ],
    },
    {
      id: "conn-002",
      name: "Coupa",
      provider: "Coupa Software",
      purpose: "Procurement data feed",
      category: "CONTRACT SOURCES",
      status: "Connected",
      lastSync: "1h ago",
      recordsSynced: 87,
      syncDirection: "Inbound",
      miniLog: [
        "Mar 28, 08:43 — 87 procurement records",
        "Mar 27, 08:31 — 91 records",
        "Mar 26, 08:29 — 85 records"
      ],
    },
  ] satisfies MockConnector[],

  // SMART ALERTS
  smartAlerts: [
    {
      id: "alert-001",
      severity: "CRITICAL" as const,
      title: "Whey Protein Isolate contract expires in 12 days",
      action: "View Contract",
      link: "/contracts",  // Will filter to NutriSource Supply Agreement 2025
    },
    {
      id: "alert-002",
      severity: "HIGH" as const,
      title: "Cost spike detected: +6.8% vs prior cost model",
      action: "Review Cost Model",
      link: "/cost-models/cm-001",  // Cost model v2.1 detail
    },
    {
      id: "alert-003",
      severity: "MEDIUM" as const,
      title: "2 unmatched raw materials in extraction",
      action: "Review Extraction",
      link: "/contracts/contract-001",  // Opens contract detail with BOM Lines tab
    },
  ],
};

// Helper functions for accessing mock data
export const getMockVendor = () => GLOBAL_MOCK_DATA.vendor;
export const getMockContractA = () => GLOBAL_MOCK_DATA.contractA;
export const getMockContractB = () => GLOBAL_MOCK_DATA.contractB;
export const getMockProduct = () => GLOBAL_MOCK_DATA.product;
export const getMockBomTree = () => GLOBAL_MOCK_DATA.bomTree;
export const getMockCostModel = () => GLOBAL_MOCK_DATA.costModel;
export const getMockValidation = () => GLOBAL_MOCK_DATA.validation;
export const getMockImpactSimulation = () => GLOBAL_MOCK_DATA.impactSimulation;
export const getMockAgents = () => GLOBAL_MOCK_DATA.agents;
export const getMockConnectors = () => GLOBAL_MOCK_DATA.connectors;
export const getMockSmartAlerts = () => GLOBAL_MOCK_DATA.smartAlerts;

// Type exports for TypeScript support
export type Vendor = typeof GLOBAL_MOCK_DATA.vendor;
export type Contract = typeof GLOBAL_MOCK_DATA.contractA;
export type Product = typeof GLOBAL_MOCK_DATA.product;
export type BomTree = typeof GLOBAL_MOCK_DATA.bomTree;
export type CostModel = typeof GLOBAL_MOCK_DATA.costModel;
export type Validation = typeof GLOBAL_MOCK_DATA.validation;
export type ImpactSimulation = typeof GLOBAL_MOCK_DATA.impactSimulation;
export type Agent = typeof GLOBAL_MOCK_DATA.agents[0];
export type Connector = MockConnector;
export type SmartAlert = typeof GLOBAL_MOCK_DATA.smartAlerts[0];