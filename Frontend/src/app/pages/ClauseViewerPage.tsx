import { useParams, useNavigate } from 'react-router';
import { FileText, ArrowLeft } from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, Button } from '../components/ui-shared';

export function ClauseViewerPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Validation', path: '/validation' }, { label: 'Report', path: `/validation/${id}` }, { label: 'Clause Viewer' }]} />
      <PageHeader title="Contract Clause Viewer" actions={<Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft className="w-4 h-4" /> Back</Button>} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem' }}>Referenced Clause</h3>
          <div className="p-4 bg-background rounded-lg border">
            <div className="flex items-center gap-2 mb-3"><FileText className="w-4 h-4 text-primary" /><span className="text-primary" style={{ fontSize: '0.75rem', fontWeight: 500 }}>Page 7, Section 4.1 - Logistics & Transportation</span></div>
            <div className="space-y-3">
              <p className="text-muted-foreground" style={{ fontSize: '0.8125rem', lineHeight: 1.7 }}>
                <span className="font-semibold">4.1 Transportation Costs.</span> The Supplier shall be responsible for arranging transportation of the Products to the Buyer's designated delivery point. Transportation costs shall not exceed <span className="bg-yellow-100 px-1 rounded font-semibold">$1.50 per kilogram</span> for domestic shipments.
              </p>
              <p className="text-muted-foreground" style={{ fontSize: '0.8125rem', lineHeight: 1.7 }}>
                A fuel surcharge of up to <span className="bg-blue-100 px-1 rounded">5% above the base transportation rate</span> may be applied when diesel prices exceed $4.00/gallon, subject to documentation.
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem' }}>Discrepancy Analysis</h3>
          <div className="space-y-4">
            <div className="p-4 bg-red-50 rounded-lg border border-red-200">
              <div className="flex items-center gap-2 mb-2"><span className="text-red-700" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Discrepancy Found</span></div>
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div><div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Contract Rate</div><div className="text-foreground" style={{ fontSize: '1rem', fontWeight: 600 }}>$1.50/kg</div></div>
                <div><div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Cost Model Rate</div><div className="text-red-600" style={{ fontSize: '1rem', fontWeight: 600 }}>$1.80/kg</div></div>
              </div>
              <div className="mt-3 pt-3 border-t border-red-200"><div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Variance</div><div className="text-red-600" style={{ fontSize: '1rem', fontWeight: 600 }}>+20.0%</div></div>
            </div>
            <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-5 h-5 rounded bg-ai-purple flex items-center justify-center"><span className="text-white" style={{ fontSize: '0.5rem' }}>AI</span></div>
                <span className="text-ai-purple" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>AI Recommendation</span>
              </div>
              <p className="text-muted-foreground" style={{ fontSize: '0.8125rem', lineHeight: 1.6 }}>
                The vendor has applied $1.80/kg for logistics, which exceeds the contractual cap of $1.50/kg by 20%. The fuel surcharge clause (max 5%) would only account for $1.575/kg at maximum. Recommend flagging this for vendor discussion and requesting supporting documentation for the excess charge.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}