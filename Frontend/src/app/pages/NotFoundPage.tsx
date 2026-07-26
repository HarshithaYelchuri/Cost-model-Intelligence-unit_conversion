import { useNavigate } from 'react-router';
import { ArrowLeft, Home, SearchX } from 'lucide-react';

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
      <div className="p-5 rounded-full bg-[#F1F5F9] mb-6">
        <SearchX className="w-10 h-10 text-[#94A3B8]" />
      </div>
      <h1 className="text-[#0F172A] dark:text-white mb-2" style={{ fontSize: '1.5rem' }}>Page Not Found</h1>
      <p className="text-[#64748B] dark:text-[#94A3B8] max-w-md mb-8" style={{ fontSize: '0.875rem' }}>
        The page you're looking for doesn't exist or has been moved. Please check the URL or navigate back to the dashboard.
      </p>
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-[#1F2937] text-[#0F172A] dark:text-white border border-[#E2E8F0] dark:border-[#334155] rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#374151] transition-colors"
          style={{ fontSize: '0.875rem' }}
        >
          <ArrowLeft className="w-4 h-4" /> Go Back
        </button>
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] transition-colors"
          style={{ fontSize: '0.875rem' }}
        >
          <Home className="w-4 h-4" /> Dashboard
        </button>
      </div>
    </div>
  );
}