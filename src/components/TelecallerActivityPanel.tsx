// TelecallerActivityPanel — REAL-TIME day-wise telecaller activity for Admin.
//
// Reads a lightweight targeted aggregate (/api/performance/activity) computed
// live from D1 — never a database sync, never a Lead Center reload. Polls
// every 10s while the tab is visible and refreshes on focus/visibility so the
// admin sees telecaller actions (Call button → CALL ATTEMPT, status changes,
// order bookings) within seconds of them happening.
//
// Metric sources (all real CRM data, nothing hardcoded):
//   CALL ATTEMPTS  = crm_call_logs rows with call_type='dialer' in range — only
//                    the CRM [Call] button creates these (status changes never
//                    inflate call attempts).
//   UNIQUE DIALED  = distinct customer mobiles among those attempts.
//   CALLING/INTERESTED/RING/BUSY/FOLLOW-UP/NOT INTERESTED = audited 'Lead
//                    Status Change' transitions INTO that status in range.
//   ORDERS/CONFIRMED/DELIVERED/RTO/CANCELLED = real order rows by booked_by.
//   CURRENT (snapshot) = what each telecaller's leads look like RIGHT NOW —
//                    shown separately, never mixed with range transitions.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { api } from '../db/apiClient';
import { syncNow } from '../db/onlineSync';
import { useAuth } from '../context/AuthContext';
import { safeFormat } from '../lib/safeFormat';
import { getBadgeClasses } from '../db/lifecycle';
import Users from 'lucide-react/dist/esm/icons/users'
import PhoneCall from 'lucide-react/dist/esm/icons/phone-call'
import Phone from 'lucide-react/dist/esm/icons/phone'
import Activity from 'lucide-react/dist/esm/icons/activity'
import RefreshCw from 'lucide-react/dist/esm/icons/refresh-cw'
import ChevronDown from 'lucide-react/dist/esm/icons/chevron-down'
import X from 'lucide-react/dist/esm/icons/x'
import ShoppingCart from 'lucide-react/dist/esm/icons/shopping-cart'
import CalendarDays from 'lucide-react/dist/esm/icons/calendar-days'

interface ActivityOrder {
  booked: number; confirmed: number; delivered: number; rto: number; cancelled: number; shipped: number;
}

interface ActivityMember {
  telecallerId: string;
  telecallerName: string;
  mobile?: string;
  assigned: number;
  callAttempts: number;
  uniqueNumbers: number;
  statusTransitions: Record<string, number>;
  statusSnapshot: Record<string, number>;
  orders: ActivityOrder;
}

interface ActivityEvent {
  kind: string;
  at: string;
  action: string;
  statusFrom?: string;
  statusTo?: string;
  notes?: string;
  agentName: string;
  telecallerId?: string;
  customerName: string;
  mobile?: string;
  leadId?: number;
}

interface ActivityResponse {
  from: string;
  to: string;
  isDetail: boolean;
  members: ActivityMember[];
  recentActivity: ActivityEvent[];
}

type RangeKey = 'today' | 'yesterday' | 'last7' | 'month' | 'custom';

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7', label: 'Last 7 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'custom', label: 'Custom' },
];

function localDayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Resolve a range into [fromISO, toISO] using the ADMIN's local timezone so
 *  "Today" really means the admin's business day. */
function resolveRange(range: RangeKey, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  if (range === 'today') return { from: localDayStart(now).toISOString(), to: now.toISOString() };
  if (range === 'yesterday') {
    const end = localDayStart(now);
    const start = new Date(end); start.setDate(end.getDate() - 1);
    return { from: start.toISOString(), to: end.toISOString() };
  }
  if (range === 'last7') {
    const start = new Date(localDayStart(now)); start.setDate(start.getDate() - 6);
    return { from: start.toISOString(), to: now.toISOString() };
  }
  if (range === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: start.toISOString(), to: now.toISOString() };
  }
  // custom
  if (customFrom && customTo) {
    const from = new Date(customFrom + 'T00:00:00');
    const to = new Date(customTo + 'T23:59:59.999');
    if (!isNaN(from.getTime()) && !isNaN(to.getTime()) && from.getTime() <= to.getTime()) {
      return { from: from.toISOString(), to: to.toISOString() };
    }
  }
  return { from: localDayStart(now).toISOString(), to: now.toISOString() };
}

const FOLLOWUP_FAMILY = ['Followup', 'Callback', 'Callback Requested', 'Not Reachable'];

/** Sum transitions that represent follow-up scheduling. */
function followupCount(tr: Record<string, number>): number {
  let n = 0;
  for (const s of FOLLOWUP_FAMILY) n += tr[s] || 0;
  return n;
}

function statCell(value: number, cls = 'font-semibold text-slate-700') {
  return <td className="px-3 py-2.5 whitespace-nowrap"><span className={cls}>{value}</span></td>;
}

function RangePill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${active ? 'bg-blue-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
    >
      {children}
    </button>
  );
}

export interface TelecallerActivityPanelHandle {
  /** Re-flush the local sync queue, then re-fetch activity from D1 (no reload). */
  refresh: () => Promise<void>;
}

// Admin-only team activity panel. `refresh()` (via ref) is the single entry
// point used by the page's top Refresh button AND this panel's own Refresh
// button; the 10s auto-refresh and focus/visibility refresh call the same
// loadAll/loadDetail fetch functions underneath.
export const TelecallerActivityPanel = forwardRef<TelecallerActivityPanelHandle, { title?: string }>(function TelecallerActivityPanel({ title }, ref) {
  const { profile, isAdmin } = useAuth();
  const [range, setRange] = useState<RangeKey>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [detail, setDetail] = useState<ActivityResponse | null>(null);
  const [selectedMember, setSelectedMember] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [autoLive, setAutoLive] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);

  const { from, to } = useMemo(() => resolveRange(range, customFrom, customTo), [range, customFrom, customTo]);
  const rangeLabel = RANGE_OPTIONS.find(r => r.key === range)?.label || 'Today';

  const loadAll = useCallback(async (quiet: boolean) => {
    if (!navigator.onLine) return;
    try {
      const res = await api.performanceActivity({ from, to });
      if (!mountedRef.current) return;
      setData(res);
      setError('');
      setLastUpdated(new Date());
    } catch (e: any) {
      if (!mountedRef.current) return;
      if (!quiet) setError(e?.message || 'Could not load activity');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [from, to]);

  const loadDetail = useCallback(async (memberId: string, quiet: boolean) => {
    if (!navigator.onLine) return;
    try {
      if (!quiet) setDetailLoading(true);
      const res = await api.performanceActivity({ from, to, memberId });
      if (mountedRef.current) setDetail(res);
    } catch (e: any) {
      if (!mountedRef.current) return;
      if (!quiet) setError(e?.message || 'Could not load member detail');
    } finally {
      if (mountedRef.current) setDetailLoading(false);
    }
  }, [from, to]);

  // MANUAL REFRESH (single source of truth with auto-refresh underneath):
  // 1) flush the local->cloud sync queue first so actions made seconds ago on
  //    this device are already on D1 (this is why a browser reload appeared to
  //    work — it re-flushed the queue on startup), 2) then re-fetch the
  //    authoritative activity aggregate + detail. Never reloads the app, never
  //    touches IndexedDB data, never wipes cache.
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await syncNow().catch(() => {});
      await loadAll(false);
      if (selectedMember) await loadDetail(selectedMember, false);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [loadAll, loadDetail, selectedMember]);
  useImperativeHandle(ref, () => ({ refresh }), [refresh]);

  // Initial load + live polling (10s while visible) + focus/visibility refresh.
  useEffect(() => {
    mountedRef.current = true;
    void loadAll(false);
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!autoLive) return;
      void loadAll(true);
      if (selectedMember) void loadDetail(selectedMember, true);
    };
    const timer = setInterval(tick, 10000);
    const onVisible = () => { if (document.visibilityState === 'visible') void tick(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mountedRef.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, autoLive, selectedMember]);

  // Detail load whenever a member is selected / range changes.
  useEffect(() => {
    if (selectedMember) void loadDetail(selectedMember, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMember, from, to]);

  // Scoped rows: admin sees everyone, a telecaller sees only their own row.
  const rows: ActivityMember[] = useMemo(() => {
    const all = data?.members || [];
    if (isAdmin || !profile?.id) return all;
    return all.filter(m => m.telecallerId === String(profile.id));
  }, [data, isAdmin, profile]);

  const selectedRow = rows.find(r => r.telecallerId === selectedMember) || null;
  const detailEvents = detail?.recentActivity || [];
  const globalEvents = data?.recentActivity || [];

  // ACTOR RESOLUTION (bugfix): show who ACTUALLY performed the action.
  // Timeline rows carry telecaller_id (the authenticated user who made the
  // change) — resolve it against the member list first, falling back to the
  // stored agent_name. This also repairs historical rows that were written
  // with agent_name='Admin' but DO carry the correct telecaller_id, without
  // ever guessing an actor or rewriting old data.
  const actorName = (ev: ActivityEvent): string => {
    if (ev.telecallerId) {
      const m = data?.members.find((mm) => mm.telecallerId === ev.telecallerId);
      if (m?.telecallerName) return m.telecallerName;
    }
    return ev.agentName && ev.agentName !== 'Telecaller' ? ev.agentName : 'Admin';
  };

  const renderFeed = (events: ActivityEvent[]) => (
    <div className="space-y-2">
      {events.length === 0 && (
        <p className="text-sm text-slate-400 italic py-4 text-center">No activity in this period yet.</p>
      )}
      {events.map((ev, i) => {
        const isCall = ev.kind === 'call';
        const isOrder = ev.action?.startsWith('Order ') || ev.action?.startsWith('Follow-up') || ev.action === 'Lead converted to Order Booked';
        return (
          <div key={i} className="flex items-start gap-2.5 py-2 border-b border-slate-50 last:border-0">
            <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${isCall ? 'bg-green-50 text-green-600' : isOrder ? 'bg-indigo-50 text-indigo-600' : 'bg-blue-50 text-blue-600'}`}>
              {isCall ? <Phone size={13} /> : isOrder ? <ShoppingCart size={13} /> : <Activity size={13} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
                <span className="font-bold text-slate-500">{safeFormat(ev.at, 'h:mm a')}</span>
                <span className="font-bold text-slate-800">{actorName(ev)}</span>
                <span className="font-bold text-slate-700">{ev.customerName || '—'}</span>
                {ev.mobile && <span className="text-slate-400">{ev.mobile}</span>}
              </div>
              <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                {isCall ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700">
                    <PhoneCall size={10} /> CALL ATTEMPT
                  </span>
                ) : ev.statusFrom && ev.statusTo && ev.statusFrom !== ev.statusTo ? (
                  <>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBadgeClasses(ev.statusFrom)}`}>{ev.statusFrom}</span>
                    <ChevronDown size={11} className="text-slate-400 -rotate-90" />
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBadgeClasses(ev.statusTo)}`}>{ev.statusTo}</span>
                  </>
                ) : (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBadgeClasses(ev.statusTo || ev.action)}`}>
                    {ev.statusTo || ev.action}
                  </span>
                )}
                {ev.notes && <span className="text-[11px] text-slate-400 truncate max-w-[220px]">{ev.notes}</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Header: title + live badge + refresh + auto-live toggle */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Activity className="text-emerald-600" size={20} />
          <div>
            <h2 className="font-bold text-slate-900 text-lg leading-tight">{title || 'Live Telecaller Activity'} — {rangeLabel}</h2>
            <p className="text-xs text-slate-500">
              {lastUpdated ? `Updated ${safeFormat(lastUpdated.toISOString(), 'h:mm:ss a')}` : 'Loading…'}
              {autoLive && <span className="ml-2 inline-flex items-center gap-1 text-emerald-600 font-bold"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> LIVE</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-500 cursor-pointer select-none">
            <input type="checkbox" checked={autoLive} onChange={(e) => setAutoLive(e.target.checked)} className="accent-emerald-600" />
            Auto-refresh
          </label>
          <button
            onClick={() => { void refresh(); }}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Range selector */}
      <div className="flex items-center flex-wrap gap-1.5">
        {RANGE_OPTIONS.map(opt => (
          <RangePill key={opt.key} active={range === opt.key} onClick={() => setRange(opt.key)}>{opt.label}</RangePill>
        ))}
        {range === 'custom' && (
          <div className="flex items-center gap-1.5 ml-1">
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/30" />
            <span className="text-xs text-slate-400">to</span>
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/30" />
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-4">
          {error}
        </div>
      )}

      {/* ===== Per-telecaller ACTIVITY table ===== */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center gap-2">
          <Users className="text-emerald-600" size={17} />
          <h3 className="font-bold text-slate-800">{isAdmin ? 'Per-Telecaller Activity' : 'My Activity'}</h3>
          <span className="ml-auto text-xs text-slate-400">{rows.length} telecaller{rows.length !== 1 ? 's' : ''} · {rangeLabel}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100 bg-slate-50">
                <th className="px-3 py-2.5 sticky left-0 bg-slate-50 z-10">Telecaller</th>
                <th className="px-3 py-2.5 text-right">Assigned</th>
                <th className="px-3 py-2.5 text-right text-emerald-700">Call Attempts</th>
                <th className="px-3 py-2.5 text-right text-emerald-700">Unique Dialed</th>
                <th className="px-3 py-2.5 text-right">Calling</th>
                <th className="px-3 py-2.5 text-right">Interested</th>
                <th className="px-3 py-2.5 text-right">Ring</th>
                <th className="px-3 py-2.5 text-right">Busy</th>
                <th className="px-3 py-2.5 text-right">Follow-up</th>
                <th className="px-3 py-2.5 text-right">Not Inter.</th>
                <th className="px-3 py-2.5 text-right">Wrong No.</th>
                <th className="px-3 py-2.5 text-right">Fake Lead</th>
                <th className="px-3 py-2.5 text-right text-indigo-700">Orders</th>
                <th className="px-3 py-2.5 text-right">Confirmed</th>
                <th className="px-3 py-2.5 text-right text-blue-700">Shipped</th>
                <th className="px-3 py-2.5 text-right text-emerald-700">Delivered</th>
                <th className="px-3 py-2.5 text-right text-rose-600">RTO</th>
                <th className="px-3 py-2.5 text-right text-slate-500">Cancelled</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={18} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={18} className="px-4 py-8 text-center text-slate-400">
                  {isAdmin ? 'No telecaller account has been created yet.' : 'No data yet.'}
                </td></tr>
              )}
              {rows.map((m) => {
                const tr = m.statusTransitions || {};
                const isSelected = selectedMember === m.telecallerId;
                return (
                  <tr
                    key={m.telecallerId}
       
                    onClick={() => setSelectedMember(isSelected ? null : m.telecallerId)}
                    className={`border-b border-slate-50 cursor-pointer transition-colors ${isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}`}
                    title="Click for detail + activity history"
                  >
                    <td className="px-3 py-2.5 sticky left-0 bg-inherit z-10">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0">
                          {m.telecallerName.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{m.telecallerName}</p>
                          {m.mobile && <p className="text-[10px] text-slate-400">{m.mobile}</p>}
                        </div>
                      </div>
                    </td>
                    {statCell(m.assigned)}
                    {statCell(m.callAttempts, 'font-bold text-emerald-700')}
                    {statCell(m.uniqueNumbers, 'font-semibold text-emerald-700')}
                    {statCell(tr['Calling'] || 0)}
                    {statCell(tr['Interested'] || 0)}
                    {statCell(tr['Ring'] || 0)}
                    {statCell(tr['Busy'] || 0)}
                    {statCell(followupCount(tr))}
                    {statCell(tr['Not Interested'] || 0)}
                    {statCell(tr['Wrong Number'] || 0)}
                    {statCell((tr['Fake Lead'] || 0) + (tr['Fake Customer'] || 0), 'font-semibold text-rose-600')}
                    {statCell(m.orders.booked, 'font-bold text-indigo-700')}
                    {statCell(m.orders.confirmed)}
                    {statCell(m.orders.shipped, 'font-semibold text-blue-700')}
                    {statCell(m.orders.delivered, 'font-bold text-emerald-700')}
                    {statCell(m.orders.rto, 'font-semibold text-rose-600')}
                    {statCell(m.orders.cancelled, 'font-semibold text-slate-500')}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ===== Selected telecaller DETAIL (Phase 9) ===== */}
      {selectedRow && (
        <div className="bg-white rounded-xl border border-emerald-200 shadow-sm overflow-hidden animate-in fade-in duration-200">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2 bg-gradient-to-r from-emerald-50 to-white">
            <div className="flex items-center gap-2">
              <span className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-sm">
                {selectedRow.telecallerName.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <h3 className="font-bold text-slate-900">{selectedRow.telecallerName}</h3>
                <p className="text-[11px] text-slate-500">{rangeLabel} · {safeFormat(from, 'dd MMM')} — {safeFormat(to, 'dd MMM, h:mm a')}</p>
              </div>
              <span className="ml-1 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                <CalendarDays size={10} /> {selectedRow.assigned} assigned now
              </span>
            </div>
            <button onClick={() => setSelectedMember(null)} className="p-1.5 hover:bg-slate-100 rounded-full" title="Close">
              <X size={18} className="text-slate-500" />
            </button>
          </div>

          <div className="p-4 grid grid-cols-1 lg:grid-cols-5 gap-4">
            {/* Today's activity numbers */}
            <div className="lg:col-span-2">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">Activity this period</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="bg-emerald-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-emerald-700 text-base">{selectedRow.callAttempts}</div>
                  <div className="text-[9px] font-bold text-emerald-600 uppercase">Call Attempts</div>
                </div>
                <div className="bg-emerald-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-emerald-700 text-base">{selectedRow.uniqueNumbers}</div>
                  <div className="text-[9px] font-bold text-emerald-600 uppercase">Unique Dialed</div>
                </div>
                <div className="bg-slate-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-slate-700 text-base">{(selectedRow.statusTransitions && Object.keys(selectedRow.statusTransitions).reduce((a, k) => a + (selectedRow.statusTransitions[k] || 0), 0)) || 0}</div>
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Status Changes</div>
                </div>
                <div className="bg-blue-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-blue-700 text-base">{selectedRow.statusTransitions['Interested'] || 0}</div>
                  <div className="text-[9px] font-bold text-blue-600 uppercase">Interested</div>
                </div>
                <div className="bg-purple-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-purple-700 text-base">{selectedRow.statusTransitions['Ring'] || 0}</div>
                  <div className="text-[9px] font-bold text-purple-600 uppercase">Ring</div>
                </div>
                <div className="bg-orange-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-orange-600 text-base">{selectedRow.statusTransitions['Busy'] || 0}</div>
                  <div className="text-[9px] font-bold text-orange-500 uppercase">Busy</div>
                </div>
                <div className="bg-amber-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-amber-600 text-base">{followupCount(selectedRow.statusTransitions || {})}</div>
                  <div className="text-[9px] font-bold text-amber-600 uppercase">Follow-ups</div>
                </div>
                <div className="bg-slate-100 rounded-lg p-2.5 text-center">
                  <div className="font-black text-slate-600 text-base">{selectedRow.statusTransitions['Not Interested'] || 0}</div>
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Not Inter.</div>
                </div>
                <div className="bg-rose-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-rose-600 text-base">{selectedRow.statusTransitions['Wrong Number'] || 0}</div>
                  <div className="text-[9px] font-bold text-rose-500 uppercase">Wrong No.</div>
                </div>
                <div className="bg-red-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-red-600 text-base">{(selectedRow.statusTransitions['Fake Lead'] || 0) + (selectedRow.statusTransitions['Fake Customer'] || 0)}</div>
                  <div className="text-[9px] font-bold text-red-500 uppercase">Fake Lead</div>
                </div>
                <div className="bg-indigo-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-indigo-700 text-base">{selectedRow.orders.booked}</div>
                  <div className="text-[9px] font-bold text-indigo-600 uppercase">Orders</div>
                </div>
                <div className="bg-blue-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-blue-700 text-base">{selectedRow.orders.shipped}</div>
                  <div className="text-[9px] font-bold text-blue-600 uppercase">Shipped</div>
                </div>
                <div className="bg-emerald-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-emerald-700 text-base">{selectedRow.orders.delivered}</div>
                  <div className="text-[9px] font-bold text-emerald-600 uppercase">Delivered</div>
                </div>
                <div className="bg-rose-50 rounded-lg p-2.5 text-center">
                  <div className="font-black text-rose-600 text-base">{selectedRow.orders.rto}</div>
                  <div className="text-[9px] font-bold text-rose-500 uppercase">RTO</div>
                </div>
                <div className="bg-slate-100 rounded-lg p-2.5 text-center">
                  <div className="font-black text-slate-600 text-base">{selectedRow.orders.cancelled}</div>
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Cancelled</div>
                </div>
              </div>

              {/* CURRENT snapshot — kept separate from period transitions */}
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-4 mb-1.5">
                Current lead status (right now, not this period)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(selectedRow.statusSnapshot || {}).filter(([, n]) => Number(n) > 0).map(([s, n]) => (
                  <span key={s} className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold ${getBadgeClasses(s)}`}>
                    {s} · {n}
                  </span>
                ))}
                {Object.keys(selectedRow.statusSnapshot || {}).filter((s) => Number((selectedRow.statusSnapshot || {})[s]) > 0).length === 0 && (
                  <span className="text-xs text-slate-400 italic">No assigned leads right now.</span>
                )}
              </div>
            </div>

            {/* Recent activity feed */}
            <div className="lg:col-span-3">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Recent activity {detailLoading ? '(refreshing…)' : ''}
              </p>
              <div className="max-h-96 overflow-y-auto pr-1">{renderFeed(detailEvents)}</div>
            </div>
          </div>
        </div>
      )}

      {/* ===== Global recent activity feed (admin audit trail, Phase 10) ===== */}
      {!selectedRow && isAdmin && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center gap-2">
            <Activity className="text-blue-600" size={17} />
            <h3 className="font-bold text-slate-800">Recent Activity — {rangeLabel}</h3>
            <span className="ml-auto text-xs text-slate-400">who · what · when · on which lead (independent audit trail)</span>
          </div>
          <div className="px-4 py-2 max-h-96 overflow-y-auto">{renderFeed(globalEvents)}</div>
        </div>
      )}

      <p className="text-xs text-slate-400">
        ⓘ Call Attempts count only the CRM [Call] button (dialer opened) — status changes can never inflate them.
        Status columns count audited status transitions into that status during the selected period;
        the current status chips show what the leads are right now, not the period. Orders are attributed to the
        telecaller who booked them (immutable booked-by), exactly like commission. All numbers are computed live from CRM data.
      </p>
    </div>
  );
}
);
