import { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  Settings as SettingsIcon,
  Loader2,
  Link as LinkIcon,
  Plus,
  ShoppingCart,
  X,
} from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Breadcrumbs } from '../components/ui-shared';
import { ConfigurePanel, type ConfigurePanelConnector } from '../components/ConfigurePanel';
import {
  fetchConnectorsOverview,
  syncProcurementContract,
  type ConnectorCardApi,
  type ConnectorSyncActivityApi,
} from '../api/apiClient';

function getConnectorTypeFromId(id: string): ConfigurePanelConnector['connectorType'] {
  if (id === 'sap-ariba') return 'sap-ariba';
  if (id === 'coupa') return 'coupa';
  return 'generic';
}

/** Backend returns 400 with this text when every PDF in the mock folder was already imported. */
function isAllDocumentsAlreadySyncedError(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes('already synced') && m.includes('no new pdf');
}

type ConnectorRow = {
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
  syncSupported: boolean;
};

function mapConnectorCard(c: ConnectorCardApi): ConnectorRow {
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    purpose: c.purpose ?? undefined,
    category: c.category,
    status: c.status,
    lastSync: c.last_sync,
    recordsSynced: c.records_synced,
    totalRecords: c.total_records ?? undefined,
    syncDirection: c.sync_direction,
    additionalInfo: c.additional_info ?? undefined,
    miniLog: c.mini_log?.length ? c.mini_log : undefined,
    syncSupported: c.sync_supported,
  };
}

type ToastState = {
  show: boolean;
  connectorName: string;
  recordCount: number;
  message?: string;
  isError?: boolean;
};

export function ConnectorsPage() {
  const [connectors, setConnectors] = useState<ConnectorRow[]>([]);
  const [recentSyncActivity, setRecentSyncActivity] = useState<ConnectorSyncActivityApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>({
    show: false,
    connectorName: '',
    recordCount: 0,
  });
  const [toastFadeIn, setToastFadeIn] = useState(false);
  const [configureConnector, setConfigureConnector] = useState<ConfigurePanelConnector | null>(null);

  const reloadOverview = useCallback(async () => {
    const overview = await fetchConnectorsOverview();
    setConnectors(overview.connectors.map(mapConnectorCard));
    setRecentSyncActivity(overview.recent_sync_activity);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        await reloadOverview();
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : 'Failed to load connectors');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadOverview]);

  useEffect(() => {
    if (!toast.show) {
      setToastFadeIn(false);
      return;
    }
    setToastFadeIn(false);
    const id = window.setTimeout(() => setToastFadeIn(true), 10);
    return () => clearTimeout(id);
  }, [toast.show, toast.connectorName, toast.recordCount, toast.message]);

  useEffect(() => {
    if (!toast.show) return;
    const dismissId = window.setTimeout(() => {
      setToast((t) => ({ ...t, show: false }));
    }, 5000);
    return () => clearTimeout(dismissId);
  }, [toast.show]);

  const handleSyncNow = async (connector: ConnectorRow) => {
    if (!connector.syncSupported) return;
    if (connector.id !== 'sap-ariba' && connector.id !== 'coupa') return;

    setSyncingId(connector.id);
    try {
      const result = await syncProcurementContract(connector.id);
      await reloadOverview();
      setToast({
        show: true,
        connectorName: connector.name,
        recordCount: 1,
        message:
          result.message ||
          'Procurement import queued — every new PDF for this connector will run one after another in the background.',
        isError: false,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Sync failed';
      if (isAllDocumentsAlreadySyncedError(msg)) {
        await reloadOverview();
        setToast({
          show: true,
          connectorName: connector.name,
          recordCount: 0,
          message:
            "You're all caught up — every document for this connector is already synced.",
          isError: false,
        });
      } else {
        setToast({
          show: true,
          connectorName: connector.name,
          recordCount: 0,
          message: msg,
          isError: true,
        });
      }
    } finally {
      setSyncingId(null);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Connected':
        return { bg: 'bg-green-500/10', text: 'text-green-600 dark:text-green-400', dot: 'bg-green-500' };
      case 'Syncing':
        return { bg: 'bg-blue-500/10', text: 'text-blue-600 dark:text-blue-400', dot: 'bg-blue-500' };
      case 'Disconnected':
        return { bg: 'bg-gray-500/10', text: 'text-gray-600 dark:text-gray-400', dot: 'bg-gray-500' };
      case 'Error':
        return { bg: 'bg-red-500/10', text: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' };
      default:
        return { bg: 'bg-gray-500/10', text: 'text-gray-600 dark:text-gray-400', dot: 'bg-gray-500' };
    }
  };

  // Group connectors by category
  const groupedConnectors = connectors.reduce((acc, connector) => {
    const category = connector.category || 'OTHER';
    if (!acc[category]) {
      acc[category] = [];
    }
    acc[category].push(connector);
    return acc;
  }, {} as Record<string, ConnectorRow[]>);

  const categories = [
    { key: 'CONTRACT SOURCES', label: 'CONTRACT SOURCES' },
    { key: 'VENDOR & RISK DATA', label: 'VENDOR & RISK DATA' },
    { key: 'PROCUREMENT & BILLING', label: 'PROCUREMENT & BILLING' },
  ];

  const toastBg = toast.isError ? '#FEE2E2' : '#DCFCE7';
  const toastColor = toast.isError ? '#B91C1C' : '#15803D';

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Connectors' }]} />
      </div>

      {loadError && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {loadError}
        </div>
      )}

      <div className="flex flex-col gap-6">
        {loading && (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading connectors…
          </div>
        )}

      {/* Grouped Connector Cards */}
      {!loading &&
        categories.map((category) => {
        const categoryConnectors = groupedConnectors[category.key] || [];
        if (categoryConnectors.length === 0) return null;

        return (
          <div key={category.key}>
            <h2 className="text-muted-foreground mb-2" style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              {category.label}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-4">
              {categoryConnectors.map((connector) => {
                const statusStyle = getStatusColor(connector.status);
                return (
                  <Card key={connector.id} className="gap-0">
                    <CardHeader className="border-b border-border px-4 py-3 pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                            <LinkIcon className="w-[18px] h-[18px] text-primary" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-base font-semibold text-foreground leading-tight">{connector.name}</CardTitle>
                            <p className="text-xs text-muted-foreground mt-0.5">{connector.provider}</p>
                            {connector.purpose && (
                              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{connector.purpose}</p>
                            )}
                          </div>
                        </div>
                        <div className={`flex items-center gap-1.5 px-1.5 py-0.5 rounded-md shrink-0 ${statusStyle.bg}`}>
                          <div className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot} ${connector.status === 'Syncing' ? 'animate-pulse' : ''}`} />
                          <span className={`text-[11px] font-medium ${statusStyle.text}`}>{connector.status}</span>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="px-4 py-3 space-y-2 pb-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Sync Direction:</span>
                        <Badge variant="outline" className="text-[11px] h-5 px-1.5 border-gray-300 text-gray-600 dark:text-gray-400">
                          {connector.syncDirection}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Last Sync:</span>
                        <span className="text-foreground font-medium tabular-nums">{connector.lastSync}</span>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Records Synced:</span>
                        <span className="text-foreground font-medium tabular-nums">
                          {connector.status === 'Syncing' && connector.totalRecords
                            ? `${connector.recordsSynced} of ${connector.totalRecords}`
                            : connector.recordsSynced}
                        </span>
                      </div>

                      {connector.additionalInfo && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-primary font-medium">{connector.additionalInfo}</span>
                        </div>
                      )}

                      {connector.status === 'Syncing' && connector.totalRecords && (
                        <div className="space-y-1">
                          <div className="text-xs text-muted-foreground">
                            Syncing... {connector.recordsSynced} of {connector.totalRecords} records
                          </div>
                          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 transition-all duration-300"
                              style={{ width: `${Math.round((connector.recordsSynced / connector.totalRecords) * 100)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex gap-1.5 pt-2 border-t border-border">
                        {connector.status === 'Disconnected' ? (
                          <Button size="sm" className="flex-1 gap-1.5 h-7 text-xs px-2" type="button" disabled>
                            <LinkIcon className="w-3 h-3" />
                            Connect
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            className="flex-1 gap-1.5 h-7 text-xs px-2"
                            type="button"
                            disabled={
                              !connector.syncSupported ||
                              connector.status === 'Syncing' ||
                              syncingId === connector.id
                            }
                            style={{ opacity: syncingId === connector.id ? 0.7 : undefined }}
                            onClick={() => void handleSyncNow(connector)}
                          >
                            {syncingId === connector.id ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Syncing…
                              </>
                            ) : (
                              <>
                                <RefreshCw className="w-3 h-3" />
                                Sync Now
                              </>
                            )}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 gap-1.5 h-7 text-xs px-2"
                          type="button"
                          onClick={() =>
                            setConfigureConnector({
                              id: connector.id,
                              name: connector.name,
                              provider: connector.provider,
                              connectorType: getConnectorTypeFromId(connector.id),
                              lastSync: connector.lastSync,
                            })
                          }
                        >
                          <SettingsIcon className="w-3 h-3" />
                          Configure
                        </Button>
                      </div>

                      {connector.miniLog && connector.miniLog.length > 0 && (
                        <div className="border-t border-border pt-2 mt-1">
                          <div className="text-[10px] font-medium text-muted-foreground mb-1 tracking-wide">RECENT ACTIVITY</div>
                          <div className="space-y-0.5">
                            {connector.miniLog.map((log, idx) => (
                              <div key={idx} className="text-[11px] text-muted-foreground leading-snug">
                                {log}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}

              <Card className="border-dashed border-2 border-border bg-muted/20 hover:bg-muted/40 transition-colors cursor-pointer gap-0">
                <CardContent className="p-4 flex flex-col items-center justify-center h-full min-h-[168px]">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-2">
                    <Plus className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-foreground font-semibold text-sm mb-1">Add Connector</h3>
                  <p className="text-xs text-muted-foreground text-center mb-3 max-w-[200px]">
                    Connect a new data source to this category
                  </p>
                  <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs" type="button">
                    <ShoppingCart className="w-3 h-3" />
                    Browse Marketplace
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        );
      })}

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-foreground" style={{ fontFamily: 'Fustat', fontSize: '21px', color: '#556161', fontWeight: 600 }}>
            Recent Sync Activity
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Connector</TableHead>
                  <TableHead>Sync Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Records Pulled</TableHead>
                  <TableHead className="text-right">Records Created</TableHead>
                  <TableHead className="text-right">Records Updated</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentSyncActivity.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-muted-foreground text-center py-8">
                      No procurement sync history yet. Run <strong>Sync Now</strong> on SAP Ariba or Coupa to import a contract PDF.
                    </TableCell>
                  </TableRow>
                ) : (
                  recentSyncActivity.map((activity, index) => (
                    <TableRow key={`${activity.connector}-${activity.timestamp}-${index}`}>
                      <TableCell className="font-medium">{activity.connector}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">{activity.sync_type}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={
                            activity.status === 'Success'
                              ? 'bg-green-500/10 text-green-600 dark:text-green-400'
                              : activity.status === 'In Progress'
                              ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                              : 'bg-red-500/10 text-red-600 dark:text-red-400'
                          }
                        >
                          {activity.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">{activity.records_pulled}</TableCell>
                      <TableCell className="text-right">{activity.records_created}</TableCell>
                      <TableCell className="text-right">{activity.records_updated}</TableCell>
                      <TableCell className="font-mono text-sm">{activity.duration}</TableCell>
                      <TableCell className="text-muted-foreground">{activity.timestamp}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      </div>

      <ConfigurePanel
        connector={configureConnector}
        isOpen={configureConnector !== null}
        onClose={() => setConfigureConnector(null)}
      />

      {toast.show && (
        <div
          className="fixed z-50 transition-opacity duration-300 ease-in-out"
          style={{
            top: '1rem',
            right: '1rem',
            padding: '10px 14px',
            fontSize: '13px',
            backgroundColor: toastBg,
            color: toastColor,
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            maxWidth: 'min(420px, calc(100vw - 2rem))',
            opacity: toastFadeIn ? 1 : 0,
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
          }}
        >
          <span style={{ flex: 1 }}>
            {toast.isError ? '✕ ' : '✓ '}
            {toast.message ??
              `Sync complete — ${toast.recordCount} record(s) synced for ${toast.connectorName}`}
          </span>
          <button
            type="button"
            onClick={() => setToast((t) => ({ ...t, show: false }))}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 2,
              color: toastColor,
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0,
            }}
            aria-label="Dismiss"
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>
      )}
    </div>
  );
}
