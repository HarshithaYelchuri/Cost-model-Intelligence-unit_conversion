import { createBrowserRouter } from 'react-router';
import { AppLayout } from './components/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { VendorListPage } from './pages/VendorListPage';
import { VendorProfilePage } from './pages/VendorProfilePage';
import { VendorFormPage } from './pages/VendorFormPage';
import { ProductListPage } from './pages/ProductListPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { ProductFormPage } from './pages/ProductFormPage';
import { IngredientListPage } from './pages/IngredientListPage';
import { IngredientDetailPage } from './pages/IngredientDetailPage';
import { IngredientFormPage } from './pages/IngredientFormPage';
import { ContractListPage } from './pages/ContractListPage';
import { ContractDetailPage } from './pages/ContractDetailPage';
import { ContractFormPage } from './pages/ContractFormPage';
import { ContractUploadPage } from './pages/ContractUploadPage';
import { ContractPDFPage } from './pages/ContractPDFPage';
import { HITLReviewPage } from './pages/HITLReviewPage';
import { ClauseViewerPage } from './pages/ClauseViewerPage';
import { CostModelListPage } from './pages/CostModelListPage';
import { CostModelDetailPage } from './pages/CostModelDetailPage';
import { CostModelUploadPage } from './pages/CostModelUploadPage';
import { ValidationListPage } from './pages/ValidationListPage';
import { ValidationDetailPage } from './pages/ValidationDetailPage';
import { AnalyticsDashboardPage } from './pages/AnalyticsDashboardPage';
import { AgentMonitoringPage } from './pages/AgentMonitoringPage';
import { SystemMonitorPage } from './pages/SystemMonitorPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ConnectorsPage } from './pages/ConnectorsPage';

export const router = createBrowserRouter([
  // Login - outside AppLayout (no sidebar/topnav)
  {
    path: '/login',
    Component: LoginPage,
  },
  {
    path: '/register',
    Component: RegisterPage,
  },
  // Main app - with AppLayout (sidebar + topnav)
  {
    path: '/',
    Component: AppLayout,
    children: [
      // Dashboard
      { index: true, Component: DashboardPage },

      // Vendors
      { path: 'vendors', Component: VendorListPage },
      { path: 'vendors/new', Component: VendorFormPage },
      { path: 'vendors/:id', Component: VendorProfilePage },
      { path: 'vendors/:id/edit', Component: VendorFormPage },

      // Contracts
      { path: 'contracts', Component: ContractListPage },
      { path: 'contracts/upload', Component: ContractUploadPage },
      { path: 'contracts/:id/edit', Component: ContractFormPage },
      { path: 'contracts/:id', Component: ContractDetailPage },
      { path: 'contracts/:id/pdf', Component: ContractPDFPage },
      { path: 'contracts/:id/review', Component: HITLReviewPage },
      { path: 'contracts/:id/clauses', Component: ClauseViewerPage },

      // Ingredients
      { path: 'ingredients', Component: IngredientListPage },
      { path: 'ingredients/new', Component: IngredientFormPage },
      { path: 'ingredients/:id', Component: IngredientDetailPage },
      { path: 'ingredients/:id/edit', Component: IngredientFormPage },

      // Products
      { path: 'products', Component: ProductListPage },
      { path: 'products/new', Component: ProductFormPage },
      { path: 'products/:id', Component: ProductDetailPage },
      { path: 'products/:id/edit', Component: ProductFormPage },

      // Cost Models
      { path: 'cost-models', Component: CostModelListPage },
      { path: 'cost-models/upload', Component: CostModelUploadPage },
      { path: 'cost-models/:id', Component: CostModelDetailPage },

      // Validation
      { path: 'validation', Component: ValidationListPage },
      { path: 'validation/:id', Component: ValidationDetailPage },

      // Analytics
      { path: 'analytics', Component: AnalyticsDashboardPage },

       // Agents
      { path: 'agents', Component: AgentMonitoringPage },

      // Connectors
      { path: 'connectors', Component: ConnectorsPage },

      // System
      { path: 'system', Component: SystemMonitorPage },

      // Settings
      { path: 'settings', Component: SettingsPage },

      // 404 - catch all within app layout
      { path: '*', Component: NotFoundPage },
    ],
  },
]);