import { memo, useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import LayoutDashboard from 'lucide-react/dist/esm/icons/layout-dashboard'
import Users from 'lucide-react/dist/esm/icons/users'
import PhoneCall from 'lucide-react/dist/esm/icons/phone-call'
import ShoppingCart from 'lucide-react/dist/esm/icons/shopping-cart'
import Truck from 'lucide-react/dist/esm/icons/truck'
import UserSquare2 from 'lucide-react/dist/esm/icons/user-square-2'
import BarChart3 from 'lucide-react/dist/esm/icons/bar-chart-3'
import Settings from 'lucide-react/dist/esm/icons/settings'
import UploadCloud from 'lucide-react/dist/esm/icons/upload-cloud'
import FileText from 'lucide-react/dist/esm/icons/file-text'
import Package from 'lucide-react/dist/esm/icons/package'
import Wallet from 'lucide-react/dist/esm/icons/wallet'
import Shield from 'lucide-react/dist/esm/icons/shield'
import Database from 'lucide-react/dist/esm/icons/database'
import UserPlus from 'lucide-react/dist/esm/icons/user-plus'
import LogOut from 'lucide-react/dist/esm/icons/log-out'
import X from 'lucide-react/dist/esm/icons/x'
import ChevronLeft from 'lucide-react/dist/esm/icons/chevron-left'
import { cn } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useSyncStatus } from '../db/syncStatus';
import { PwaInstallButton } from './PwaInstallButton';
import logo from '../assets/logo.png';

interface NavItem {
  name: string;
  path: string;
  icon: any;
  adminOnly?: boolean;
}

// Sidebar is organised into 4 groups (Daily / Business / Reports / System).
// NDR, Delivered, Undelivered, Courier Analytics, Invoice Settings and
// WhatsApp Auto remain fully functional — they moved into tabs on their
// parent pages (routes unchanged, deep links still work).
interface NavGroup { title: string; items: NavItem[]; }

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Daily Operations',
    items: [
      { name: 'Dashboard', path: '/', icon: LayoutDashboard },
      { name: 'Lead Center', path: '/leads', icon: Users },
      { name: 'Follow-ups', path: '/followups', icon: PhoneCall },
      { name: 'Orders', path: '/orders', icon: ShoppingCart },
      { name: 'All Customers', path: '/customers', icon: UserSquare2, adminOnly: true },
    ],
  },
  {
    title: 'Business',
    items: [
      { name: 'Logistics', path: '/logistics', icon: Truck, adminOnly: true },
      { name: 'Inventory', path: '/inventory', icon: Package, adminOnly: true },
      { name: 'Payments', path: '/payments', icon: Wallet, adminOnly: true },
      { name: 'Invoices', path: '/invoices', icon: FileText, adminOnly: true },
      { name: 'Bulk Import', path: '/bulk-import', icon: UploadCloud, adminOnly: true },
    ],
  },
  {
    title: 'Reports',
    items: [
      { name: 'Analytics', path: '/analytics', icon: BarChart3, adminOnly: true },
      { name: 'My Performance', path: '/performance', icon: BarChart3, adminOnly: false },
      { name: 'GST Reports', path: '/gst-reports', icon: FileText, adminOnly: true },
    ],
  },
  {
    title: 'System',
    items: [
      { name: 'Team Management', path: '/team', icon: UserPlus, adminOnly: true },
      { name: 'Settings', path: '/settings', icon: Settings, adminOnly: true },
      { name: 'Backup Center', path: '/backup', icon: Shield, adminOnly: true },
      { name: 'DB Health', path: '/db-health', icon: Database, adminOnly: true },
    ],
  },
];

const COLLAPSE_KEY = 'crm:sidebar-collapsed';

export const Sidebar = memo(function Sidebar() {
  const { profile, isAdmin, logout } = useAuth();
  const sync = useSyncStatus();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* noop */ }
  }, [collapsed]);

  // Mobile drawer — controlled via custom events from the topbar hamburger
  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    const close = () => setOpen(false);
    window.addEventListener('crm:toggle-sidebar', toggle);
    window.addEventListener('crm:close-sidebar', close);
    return () => {
      window.removeEventListener('crm:toggle-sidebar', toggle);
      window.removeEventListener('crm:close-sidebar', close);
    };
  }, []);

  const visibleGroups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((item) => !item.adminOnly || isAdmin) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      {/* Mobile overlay */}
      <div
        className={cn(
          'fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden transition-opacity duration-200',
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        )}
        onClick={() => setOpen(false)}
      />
      <aside
        className={cn(
          'av-sidebar fixed inset-y-0 left-0 z-50 w-72 flex flex-col text-white transform transition-[transform,width] duration-300 ease-out lg:static lg:translate-x-0 lg:z-auto',
          collapsed ? 'lg:w-20' : 'lg:w-72',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Desktop collapse handle */}
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex absolute -right-3 top-24 z-10 h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-900/50 ring-1 ring-white/20 hover:bg-indigo-500 transition"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronLeft
            size={16}
            className={cn('transition-transform duration-300', collapsed && 'rotate-180')}
          />
        </button>

        <div className={cn('p-4 lg:p-5 flex items-center gap-3', collapsed && 'lg:justify-center')}>
          <img
            src={logo}
            alt="AVNIDEEP logo"
            draggable={false}
            className="h-10 w-10 shrink-0 rounded-xl bg-white/5 object-contain ring-1 ring-white/15 shadow-lg shadow-black/30"
          />
          <div className={cn('leading-tight min-w-0', collapsed && 'lg:hidden')}>
            <h1 className="text-lg font-bold tracking-wide font-[Space_Grotesk]">
              <span className="av-glow-text">AVNIDEEP</span>
              <span className="text-white">CRM</span>
            </h1>
            <span className="text-[10px] font-bold tracking-[0.22em] text-indigo-300/80 block">
              PRO EDITION
            </span>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="lg:hidden ml-auto p-2 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto av-scroll-thin py-2">
          <ul className="space-y-1 px-2.5">
            {visibleGroups.map((group) => (
              <li key={group.title} className="mb-2">
                {collapsed ? (
                  <div className="hidden lg:block h-px mx-1.5 my-2 bg-white/10" />
                ) : (
                  <p className="px-3 pt-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {group.title}
                  </p>
                )}
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        onClick={() => setOpen(false)}
                        title={item.name}
                        className={({ isActive }) =>
                          cn(
                            'relative flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group',
                            collapsed && 'lg:justify-center lg:px-0',
                            isActive
                              ? 'av-nav-active'
                              : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                          )
                        }
                      >
                        <item.icon size={20} className="shrink-0 transition-transform duration-200 group-hover:scale-110" />
                        <span className={cn('font-medium truncate', collapsed && 'lg:hidden')}>
                          {item.name}
                        </span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </nav>

        <div className="p-3 border-t border-white/10 space-y-3">
          <div className={cn(collapsed && 'lg:hidden')}>
            <PwaInstallButton variant="light" />
          </div>
          {profile && (
            <div className={cn('flex items-center', collapsed ? 'lg:justify-center' : 'justify-between')}>
              <div className={cn('min-w-0', collapsed && 'lg:hidden')}>
                <div className="text-sm font-bold text-white truncate">{profile.full_name}</div>
                <div className="text-[11px] text-slate-400">
                  <span className="font-semibold">{isAdmin ? 'Admin' : 'Telecaller'}</span>
                  {profile.mobile ? ` • ${profile.mobile}` : ''}
                </div>
              </div>
              <button
                onClick={logout}
                title="Logout"
                className="p-2 rounded-lg text-slate-400 hover:bg-white/10 hover:text-red-400 transition"
              >
                <LogOut size={16} />
              </button>
            </div>
          )}
          <div className={cn('text-[11px] text-slate-400 flex items-center gap-1.5', collapsed && 'lg:justify-center')}>
            <span
              className={cn(
                'inline-block w-2 h-2 rounded-full',
                sync.online ? (sync.pending > 0 ? 'bg-amber-400' : 'bg-emerald-400') : 'bg-red-400'
              )}
              style={{ boxShadow: sync.online ? '0 0 8px rgba(52,211,153,0.8)' : '0 0 8px rgba(248,113,113,0.8)' }}
            />
            <span className={cn(collapsed && 'lg:hidden')}>
              {sync.online
                ? sync.pending > 0
                  ? `${sync.pending} item(s) sync pending…`
                  : 'Online • Synced'
                : 'Offline Mode'}
            </span>
          </div>
          <div className={cn('text-[10px] text-slate-600 mt-1', collapsed && 'lg:hidden')}>
            v1.0.0 • Cloud Sync
          </div>
        </div>
      </aside>
    </>
  );
});
