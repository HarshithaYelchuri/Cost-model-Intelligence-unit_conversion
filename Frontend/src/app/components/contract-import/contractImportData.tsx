import type { LucideIcon } from 'lucide-react';
import { Cloud, Building2 } from 'lucide-react';

export interface ContractImportConnector {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  iconColor: string;
  iconBg: string;
}

export interface ContractImportMockFile {
  id: string;
  name: string;
  date: string;
  size: string;
}

/** Same connector list as Import Contracts modal (UI-only). */
export const CONTRACT_IMPORT_CONNECTORS: ContractImportConnector[] = [
  {
    id: 'google-drive',
    name: 'Google Drive',
    description: 'Import contract PDFs from your Google Drive folders',
    icon: Cloud,
    iconColor: 'text-blue-600',
    iconBg: 'bg-blue-50 dark:bg-blue-900/20',
  },
  {
    id: 'onedrive',
    name: 'OneDrive',
    description: 'Connect to Microsoft OneDrive to import documents',
    icon: Cloud,
    iconColor: 'text-sky-600',
    iconBg: 'bg-sky-50 dark:bg-sky-900/20',
  },
  {
    id: 'sap-ariba',
    name: 'SAP Ariba',
    description: 'Connect to SAP Ariba to import procurement contracts',
    icon: Building2,
    iconColor: 'text-indigo-600',
    iconBg: 'bg-indigo-50 dark:bg-indigo-900/20',
  },
  {
    id: 'coupa',
    name: 'Coupa',
    description: 'Connect to Coupa procurement platform to sync contracts',
    icon: Building2,
    iconColor: 'text-orange-600',
    iconBg: 'bg-orange-50 dark:bg-orange-900/20',
  },
];

export const CONTRACT_IMPORT_MOCK_FILES: Record<string, ContractImportMockFile[]> = {
  'google-drive': [
    { id: 'gd-1', name: 'Cargill Master Agreement 2024.pdf', date: '2024-03-15', size: '2.4 MB' },
    { id: 'gd-2', name: 'Kerry Group Purchase Order.pdf', date: '2024-03-14', size: '1.8 MB' },
    { id: 'gd-3', name: 'ADM Contract Amendment Q1.pdf', date: '2024-03-10', size: '892 KB' },
    { id: 'gd-4', name: 'Ingredion Supply Agreement.pdf', date: '2024-03-08', size: '3.2 MB' },
    { id: 'gd-5', name: 'Tate & Lyle Renewal Contract.pdf', date: '2024-03-05', size: '1.5 MB' },
  ],
  onedrive: [
    { id: 'od-1', name: 'Annual Contract - Cargill.pdf', date: '2024-03-12', size: '2.1 MB' },
    { id: 'od-2', name: 'Kerry Terms and Conditions.pdf', date: '2024-03-11', size: '1.2 MB' },
    { id: 'od-3', name: 'Q1 2024 Supplier Agreements.pdf', date: '2024-03-09', size: '4.5 MB' },
  ],
  'sap-ariba': [
    { id: 'sa-1', name: 'SAP Ariba Contract #2024-089.pdf', date: '2024-03-16', size: '1.9 MB' },
    { id: 'sa-2', name: 'SAP Ariba Contract #2024-088.pdf', date: '2024-03-15', size: '2.2 MB' },
    { id: 'sa-3', name: 'SAP Ariba Contract #2024-087.pdf', date: '2024-03-14', size: '1.7 MB' },
  ],
  coupa: [
    { id: 'cp-1', name: 'Coupa Contract #2024-089.pdf', date: '2024-03-16', size: '1.9 MB' },
    { id: 'cp-2', name: 'Coupa Contract #2024-088.pdf', date: '2024-03-15', size: '2.2 MB' },
    { id: 'cp-3', name: 'Coupa Contract #2024-087.pdf', date: '2024-03-14', size: '1.7 MB' },
  ],
};
