import { useState, useEffect } from 'react';
import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { Toaster } from 'sonner';
import { useTheme } from './ThemeContext';

export function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { darkMode } = useTheme();

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setSidebarCollapsed(true);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <div className="h-screen w-full flex bg-background transition-colors duration-300">

      {/* Sidebar */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      {/* Right Side */}
      <div
        className={`flex flex-col flex-1 h-full w-full transition-all duration-300 ${
          sidebarCollapsed ? 'ml-[72px]' : 'ml-[220px]'
        }`}
      >
        {/* Top Navigation */}
        <TopNav sidebarCollapsed={sidebarCollapsed} />

        {/* Main Content */}
        <main className="flex-1 overflow-auto pt-16 w-full">
          <div className="px-5 pb-5 w-full">
            <Outlet />
          </div>
        </main>
      </div>

      <Toaster
        theme={darkMode ? 'dark' : 'light'}
        position="bottom-right"
        toastOptions={{
          style: {
            borderRadius: '12px',
            border: '1px solid var(--border)',
            fontSize: '0.8125rem',
          },
        }}
        richColors
        closeButton
      />
    </div>
  );
}