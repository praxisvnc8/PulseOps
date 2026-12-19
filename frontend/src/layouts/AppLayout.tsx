import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  LayoutDashboard,
  Menu,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useHealthQuery } from '../hooks/usePulseOps';
import { cn } from '../utils/format';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/monitors', label: 'Monitors', icon: Radio, end: false },
  { to: '/incidents', label: 'Incidents', icon: AlertTriangle, end: false },
];

export function AppLayout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const healthQuery = useHealthQuery();

  const apiHealthy = healthQuery.data?.status === 'ok';
  const apiDegraded = healthQuery.data?.status === 'degraded';

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-[#232B36] px-5">
        <Link
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
            <Activity className="h-4.5 w-4.5" />
          </div>
          <div className="leading-tight">
            <span className="block text-sm font-semibold tracking-tight text-[#E6EDF3]">
              PulseOps
            </span>
            <span className="block text-[10px] font-medium tracking-wider text-[#64748B] uppercase">
              Health Monitor
            </span>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1 text-[#8B949E] hover:bg-[#161C24] hover:text-[#E6EDF3] lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActive
                    ? 'bg-[#161C24] text-[#E6EDF3] ring-1 ring-[#232B36]'
                    : 'text-[#8B949E] hover:bg-[#161C24]/60 hover:text-[#E6EDF3]',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </NavLink>
          );
        })}

        <div className="pt-4">
          <Link
            to="/monitors/new"
            onClick={() => setMobileOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            Add Monitor
          </Link>
        </div>
      </nav>

      <div className="border-t border-[#232B36] p-4">
        <div className="rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                apiHealthy && 'bg-emerald-400',
                apiDegraded && 'bg-amber-400',
                healthQuery.isError && 'bg-rose-400',
                healthQuery.isLoading && 'bg-slate-400',
              )}
            />
            <span className="text-xs font-medium text-[#E6EDF3]">
              {healthQuery.isLoading
                ? 'Checking API...'
                : apiHealthy
                  ? 'API Connected'
                  : apiDegraded
                    ? 'API Degraded'
                    : 'API Offline'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Database:{' '}
            <span className="font-mono text-[#8B949E]">
              {healthQuery.data?.database ?? (healthQuery.isError ? 'unreachable' : '...')}
            </span>
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0B0F14] text-[#E6EDF3]">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-[#232B36] bg-[#0E1319] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 h-full w-64 border-r border-[#232B36] bg-[#0E1319]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#232B36] bg-[#0B0F14]/90 px-4 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#232B36] bg-[#11161D] p-1.5 text-[#E6EDF3]"
              aria-label="Open navigation"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <span className="text-sm font-semibold">PulseOps</span>
          </div>
          <Link
            to="/monitors/new"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Link>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
