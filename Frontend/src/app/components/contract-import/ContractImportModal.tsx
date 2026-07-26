import { useState, useEffect } from 'react';
import {
  FileText,
  X,
  Cloud,
  Mail,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Key,
  Download,
  Eye,
} from 'lucide-react';
import { Button } from '../ui-shared';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import {
  CONTRACT_IMPORT_CONNECTORS,
  CONTRACT_IMPORT_MOCK_FILES,
} from './contractImportData';

export type ContractImportModalStep =
  | 'select'
  | 'setup'
  | 'connecting'
  | 'files'
  | 'importing'
  | 'success';

export interface ContractImportModalProps {
  open: boolean;
  onClose: () => void;
  /** When set while opening, skip connector grid and go straight to connect step (same as clicking a connector card). */
  initialConnectorId?: string | null;
  /** Called when user goes back from setup to the full connector list (clears parent preset). */
  onLeavePresetSelection?: () => void;
  /** Fires after simulated import completes (e.g. refresh contract list). */
  onImportSuccess?: () => void;
}

export function ContractImportModal({
  open,
  onClose,
  initialConnectorId = null,
  onLeavePresetSelection,
  onImportSuccess,
}: ContractImportModalProps) {
  const [currentStep, setCurrentStep] = useState<ContractImportModalStep>('select');
  const [selectedConnector, setSelectedConnector] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [importedCount, setImportedCount] = useState(0);
  const [importProgress, setImportProgress] = useState(0);

  const [sapAribaRealm, setSapAribaRealm] = useState('');
  const [sapAribaApiKey, setSapAribaApiKey] = useState('');
  const [coupaApiUrl, setCoupaApiUrl] = useState('');
  const [coupaApiKey, setCoupaApiKey] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialConnectorId) {
      setSelectedConnector(initialConnectorId);
      setCurrentStep('setup');
    } else {
      setCurrentStep('select');
      setSelectedConnector(null);
    }
    setSelectedFiles(new Set());
    setSapAribaRealm('');
    setSapAribaApiKey('');
    setCoupaApiUrl('');
    setCoupaApiKey('');
  }, [open, initialConnectorId]);

  const resetForms = () => {
    setSapAribaRealm('');
    setSapAribaApiKey('');
    setCoupaApiUrl('');
    setCoupaApiKey('');
  };

  const handleConnectorSelect = (connectorId: string) => {
    setSelectedConnector(connectorId);
    setCurrentStep('setup');
  };

  const handleBackToSelection = () => {
    setCurrentStep('select');
    setSelectedConnector(null);
    resetForms();
    onLeavePresetSelection?.();
  };

  const handleConnect = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
  };

  const handleGoogleAuth = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
  };

  const handleMicrosoftAuth = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
  };

  const handleFileToggle = (fileId: string) => {
    const next = new Set(selectedFiles);
    if (next.has(fileId)) next.delete(fileId);
    else next.add(fileId);
    setSelectedFiles(next);
  };

  const handleSelectAll = () => {
    if (!selectedConnector) return;
    const files = CONTRACT_IMPORT_MOCK_FILES[selectedConnector] || [];
    if (selectedFiles.size === files.length) {
      setSelectedFiles(new Set());
    } else {
      setSelectedFiles(new Set(files.map((f) => f.id)));
    }
  };

  const handleImportSelected = () => {
    setCurrentStep('importing');
    setImportedCount(selectedFiles.size);
    let progress = 0;
    const interval = setInterval(() => {
      progress += 10;
      setImportProgress(progress);
      if (progress >= 100) {
        clearInterval(interval);
        setCurrentStep('success');
        onImportSuccess?.();
        toast.success(`Successfully imported ${selectedFiles.size} contracts`);
      }
    }, 300);
  };

  const handleCloseModal = () => {
    onClose();
    setCurrentStep('select');
    setSelectedConnector(null);
    setSelectedFiles(new Set());
    resetForms();
  };

  const handleViewContracts = () => {
    handleCloseModal();
  };

  const availableFiles = selectedConnector
    ? CONTRACT_IMPORT_MOCK_FILES[selectedConnector] || []
    : [];
  const selectedConnectorData = CONTRACT_IMPORT_CONNECTORS.find((c) => c.id === selectedConnector);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
            onClick={currentStep === 'importing' ? undefined : handleCloseModal}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-card rounded-xl shadow-2xl border border-border w-full max-w-3xl max-h-[85vh] overflow-hidden">
              {currentStep === 'select' && (
                <>
                  <div className="px-6 py-4 border-b border-border">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                          Import Contracts
                        </h3>
                        <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                          Choose a source to import contract PDFs
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <X className="w-5 h-5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 overflow-y-auto max-h-[calc(85vh-120px)]">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {CONTRACT_IMPORT_CONNECTORS.map((connector) => {
                        const Icon = connector.icon;
                        return (
                          <motion.div
                            key={connector.id}
                            whileHover={{ y: -1, boxShadow: '0 6px 16px rgba(77,174,201,0.12)' }}
                            className="p-2.5 sm:p-3 rounded-lg border border-border hover:border-primary/50 bg-card cursor-pointer transition-all flex flex-col items-center text-center gap-1.5 min-w-0"
                            onClick={() => handleConnectorSelect(connector.id)}
                          >
                            <div className={`p-1.5 sm:p-2 rounded-md ${connector.iconBg} shrink-0`}>
                              <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${connector.iconColor}`} />
                            </div>
                            <h4
                              className="text-foreground font-semibold leading-tight line-clamp-2 w-full"
                              style={{ fontSize: '0.6875rem' }}
                            >
                              {connector.name}
                            </h4>
                            <button
                              type="button"
                              className="mt-0.5 px-2 py-0.5 rounded-md font-medium bg-muted text-foreground hover:bg-border transition-colors w-full max-w-[5.5rem]"
                              style={{ fontSize: '0.625rem' }}
                            >
                              Connect
                            </button>
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {currentStep === 'setup' && selectedConnectorData && (
                <>
                  <div className="px-6 py-4 border-b border-border">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleBackToSelection}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                      </button>
                      <div className="flex-1">
                        <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                          Connect to {selectedConnectorData.name}
                        </h3>
                        <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                          Authorize access to import contracts
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <X className="w-5 h-5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>

                  <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
                    <div className="max-w-md mx-auto">
                      {selectedConnector === 'google-drive' && (
                        <div className="space-y-4">
                          <div className="text-center">
                            <div
                              className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-4 flex items-center justify-center`}
                            >
                              <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                            </div>
                            <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                              Sign in with your Google account to access {selectedConnectorData.name}
                            </p>
                            <Button onClick={handleGoogleAuth} className="w-full justify-center">
                              <Mail className="w-4 h-4" /> Sign in with Google
                            </Button>
                          </div>
                        </div>
                      )}

                      {selectedConnector === 'onedrive' && (
                        <div className="space-y-4">
                          <div className="text-center">
                            <div
                              className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-4 flex items-center justify-center`}
                            >
                              <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                            </div>
                            <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                              Sign in with your Microsoft account to access {selectedConnectorData.name}
                            </p>
                            <Button onClick={handleMicrosoftAuth} className="w-full justify-center">
                              <Cloud className="w-4 h-4" /> Sign in with Microsoft
                            </Button>
                          </div>
                        </div>
                      )}

                      {selectedConnector === 'sap-ariba' && (
                        <div className="space-y-4">
                          <div>
                            <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                              URL
                            </label>
                            <input
                              type="text"
                              value={sapAribaRealm}
                              onChange={(e) => setSapAribaRealm(e.target.value)}
                              placeholder="https://your-realm.sapariba.com"
                              className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                              style={{ fontSize: '0.875rem' }}
                            />
                          </div>
                          <div>
                            <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                              API Key
                            </label>
                            <input
                              type="password"
                              value={sapAribaApiKey}
                              onChange={(e) => setSapAribaApiKey(e.target.value)}
                              placeholder="Enter your SAP Ariba API key"
                              className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                              style={{ fontSize: '0.875rem' }}
                            />
                          </div>
                          <Button
                            onClick={handleConnect}
                            className="w-full justify-center"
                            disabled={!sapAribaRealm || !sapAribaApiKey}
                          >
                            <Key className="w-4 h-4" /> Connect to SAP Ariba
                          </Button>
                        </div>
                      )}

                      {selectedConnector === 'coupa' && (
                        <div className="space-y-4">
                          <div>
                            <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                              API URL
                            </label>
                            <input
                              type="text"
                              value={coupaApiUrl}
                              onChange={(e) => setCoupaApiUrl(e.target.value)}
                              placeholder="https://your-instance.coupahost.com"
                              className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                              style={{ fontSize: '0.875rem' }}
                            />
                          </div>
                          <div>
                            <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                              API Key
                            </label>
                            <input
                              type="password"
                              value={coupaApiKey}
                              onChange={(e) => setCoupaApiKey(e.target.value)}
                              placeholder="Enter your Coupa API key"
                              className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                              style={{ fontSize: '0.875rem' }}
                            />
                          </div>
                          <Button
                            onClick={handleConnect}
                            className="w-full justify-center"
                            disabled={!coupaApiUrl || !coupaApiKey}
                          >
                            <Key className="w-4 h-4" /> Connect to Coupa
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {currentStep === 'connecting' && selectedConnectorData && (
                <div className="p-12">
                  <div className="text-center">
                    <div
                      className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-6 flex items-center justify-center relative`}
                    >
                      <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                      <div className="absolute -bottom-1 -right-1">
                        <Loader2 className="w-6 h-6 text-primary animate-spin" />
                      </div>
                    </div>
                    <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.125rem' }}>
                      Connecting to {selectedConnectorData.name}...
                    </h3>
                    <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                      Authenticating and retrieving your contract files
                    </p>
                  </div>
                </div>
              )}

              {currentStep === 'files' && (
                <>
                  <div className="px-6 py-4 border-b border-border">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleBackToSelection}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                      </button>
                      <div className="flex-1">
                        <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                          Select Contracts to Import
                        </h3>
                        <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                          {selectedFiles.size} of {availableFiles.length} files selected
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <X className="w-5 h-5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>

                  <div className="px-6 py-4 border-b border-border bg-muted/30">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handleSelectAll}
                        className="text-primary hover:text-primary-dark font-medium transition-colors"
                        style={{ fontSize: '0.875rem' }}
                      >
                        {selectedFiles.size === availableFiles.length ? 'Deselect All' : 'Select All'}
                      </button>
                      <Button onClick={handleImportSelected} disabled={selectedFiles.size === 0}>
                        <Download className="w-4 h-4" /> Import Selected ({selectedFiles.size})
                      </Button>
                    </div>
                  </div>

                  <div className="overflow-y-auto max-h-[calc(85vh-220px)]">
                    {availableFiles.length === 0 ? (
                      <div className="p-12 text-center">
                        <FileText className="w-12 h-12 text-muted-light mx-auto mb-4" />
                        <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1rem' }}>
                          No contracts found
                        </h3>
                        <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                          No contract files were found in this source
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-border">
                        {availableFiles.map((file) => (
                          <div
                            key={file.id}
                            className="px-6 py-4 hover:bg-muted/30 transition-colors cursor-pointer"
                            onClick={() => handleFileToggle(file.id)}
                          >
                            <div className="flex items-center gap-4">
                              <input
                                type="checkbox"
                                checked={selectedFiles.has(file.id)}
                                onChange={() => handleFileToggle(file.id)}
                                className="w-4 h-4 rounded border-border text-primary focus:ring-2 focus:ring-primary/30 cursor-pointer"
                                onClick={(e) => e.stopPropagation()}
                              />
                              <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-900/10 flex items-center justify-center shrink-0">
                                <FileText className="w-5 h-5 text-blue-600" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="text-foreground font-medium truncate" style={{ fontSize: '0.875rem' }}>
                                  {file.name}
                                </div>
                                <div
                                  className="text-muted-foreground flex items-center gap-2"
                                  style={{ fontSize: '0.75rem' }}
                                >
                                  <span>{file.date}</span>
                                  <span>•</span>
                                  <span>{file.size}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {currentStep === 'importing' && (
                <div className="p-12">
                  <div className="text-center">
                    <div className="w-16 h-16 mx-auto mb-6 relative">
                      <Loader2 className="w-16 h-16 text-primary animate-spin" />
                    </div>
                    <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.125rem' }}>
                      Importing contracts...
                    </h3>
                    <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                      Processing {importedCount} {importedCount === 1 ? 'file' : 'files'}. This may take a moment.
                    </p>
                    <div className="w-full max-w-md mx-auto">
                      <div className="w-full bg-muted/30 h-2.5 rounded-full overflow-hidden">
                        <motion.div
                          className="h-2.5 bg-primary rounded-full"
                          initial={{ width: 0 }}
                          animate={{ width: `${importProgress}%` }}
                          transition={{ duration: 0.3 }}
                        />
                      </div>
                      <div className="mt-2 text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                        {importProgress}% complete
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {currentStep === 'success' && (
                <>
                  <div className="px-6 py-4 border-b border-border">
                    <div className="flex items-center justify-between">
                      <h3 className="text-foreground font-semibold" style={{ fontSize: '1.125rem' }}>
                        Import Complete
                      </h3>
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="p-2 rounded-lg hover:bg-muted transition-colors"
                      >
                        <X className="w-5 h-5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>
                  <div className="p-12">
                    <div className="text-center">
                      <div className="w-16 h-16 rounded-full bg-success/10 mx-auto mb-6 flex items-center justify-center">
                        <CheckCircle2 className="w-8 h-8 text-success" />
                      </div>
                      <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.25rem' }}>
                        Contracts imported successfully
                      </h3>
                      <p className="text-muted-foreground mb-8" style={{ fontSize: '0.875rem' }}>
                        {importedCount} {importedCount === 1 ? 'contract has' : 'contracts have'} been added to your list
                      </p>
                      <div className="flex justify-center gap-3">
                        <Button variant="secondary" onClick={handleCloseModal}>
                          Close
                        </Button>
                        <Button onClick={handleViewContracts}>
                          <Eye className="w-4 h-4" /> View Contracts
                        </Button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
