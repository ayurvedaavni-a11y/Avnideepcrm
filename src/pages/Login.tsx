import { FormEvent, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import PhoneCall from 'lucide-react/dist/esm/icons/phone-call'
import Lock from 'lucide-react/dist/esm/icons/lock'
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right'
import ArrowLeft from 'lucide-react/dist/esm/icons/arrow-left'
import Loader2 from 'lucide-react/dist/esm/icons/loader-2'
import ShieldCheck from 'lucide-react/dist/esm/icons/shield-check'
import Users from 'lucide-react/dist/esm/icons/users'
import { cn } from '../lib/utils';
import { PwaInstallButton } from '../components/PwaInstallButton';
import logo from '../assets/logo.png';

type LoginRole = 'admin' | 'telecaller';

interface Props {
  onContinueOffline: () => void;
}

export function Login({ onContinueOffline: _onContinueOffline }: Props) {
  const { login } = useAuth();
  const [role, setRole] = useState<LoginRole | null>(null);
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !role) return;
    setError('');
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10) { setError('Enter a valid 10-digit mobile number.'); return; }
    if (pin.trim().length < 4) { setError('Enter a valid PIN.'); return; }
    setBusy(true);
    try {
      const res = await login(digits, pin, role);
      if (!res.ok) setError(res.error || 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const isAdmin = role === 'admin';

  return (
    <div className="min-h-screen w-full flex items-center justify-center relative overflow-hidden font-sans">
      {/* ambient glows + grid overlay — mint / cyan / peach, like Dashboard V22 */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute -top-40 -left-40 w-[520px] h-[520px] bg-emerald-300/40 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -right-40 w-[520px] h-[520px] bg-cyan-200/50 rounded-full blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[720px] h-[720px] bg-emerald-200/30 rounded-full blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(47,107,87,0.06),transparent_60%)]" />
      </div>

      <div className="relative w-full max-w-3xl px-6 py-10">
        {/* Brand */}
        <div className="text-center mb-10">
          <img
            src={logo}
            alt="AVNIDEEP logo"
            draggable={false}
            className="mx-auto mb-5 h-20 w-20 rounded-2xl bg-white/80 object-contain shadow-xl shadow-emerald-900/10 ring-1 ring-black/5"
          />
          <h1 className="text-3xl font-black tracking-wider text-slate-900">
            AVNIDEEP<span className="text-emerald-600">CRM</span>
            <span className="text-xs text-emerald-700 font-bold block mt-1 tracking-[0.3em]">PRO EDITION</span>
          </h1>
          <p className="text-slate-500 text-sm mt-4">Online multi-user CRM — choose your role</p>
        </div>

        {role === null ? (
          /* ---- Step 1: Role selection ---- */
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <button
              type="button"
              onClick={() => { setRole('admin'); setError(''); }}
              className="group relative text-left bg-white/70 backdrop-blur-xl border border-black/5 hover:border-emerald-400/70 rounded-2xl p-7 transition-all duration-200 hover:-translate-y-1 shadow-lg shadow-emerald-900/5 hover:shadow-xl hover:shadow-emerald-900/10"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex w-12 h-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 shadow-lg shadow-emerald-900/20 group-hover:scale-105 transition">
                  <ShieldCheck size={24} className="text-white" />
                </span>
                <ArrowRight size={18} className="text-emerald-600 opacity-0 group-hover:opacity-100 transition" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Admin Login</h2>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Full Access — Dashboard, Team Management, Settings, Reports, Inventory, Payments, Invoices
              </p>
              <div className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                <Lock size={12} /> Sirf admin accounts
              </div>
            </button>

            <button
              type="button"
              onClick={() => { setRole('telecaller'); setError(''); }}
              className="group relative text-left bg-white/70 backdrop-blur-xl border border-black/5 hover:border-teal-400/70 rounded-2xl p-7 transition-all duration-200 hover:-translate-y-1 shadow-lg shadow-emerald-900/5 hover:shadow-xl hover:shadow-emerald-900/10"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex w-12 h-12 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 shadow-lg shadow-teal-900/20 group-hover:scale-105 transition">
                  <Users size={24} className="text-white" />
                </span>
                <ArrowRight size={18} className="text-teal-600 opacity-0 group-hover:opacity-100 transition" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Telecaller Login</h2>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Leads, SpaceL Follow-ups & Orders — apna daily calling pipeline
              </p>
              <div className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-700">
                <Lock size={12} /> Sirf telecaller accounts
              </div>
            </button>
          </div>
        ) : (
          /* ---- Step 2: Role-specific login form ---- */
          <div className="max-w-md mx-auto">
            <form onSubmit={handleSubmit} autoComplete="off" className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-2xl p-8 shadow-xl shadow-emerald-900/10 space-y-5">
              <button
                type="button"
                onClick={() => { setRole(null); setError(''); }}
                className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 transition"
              >
                <ArrowLeft size={14} /> Change role
              </button>

              <div className="text-center">
                <div className={cn(
                  'inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 border',
                  isAdmin
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-teal-50 text-teal-700 border-teal-200'
                )}>
                  {isAdmin ? <ShieldCheck size={12} /> : <Users size={12} />}
                  {isAdmin ? 'ADMIN LOGIN' : 'TELECALLER LOGIN'}
                </div>
                <p className="text-slate-500 text-xs">
                  Only {isAdmin ? 'admin' : 'telecaller'} accounts can log in here
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                  <PhoneCall size={14} /> Mobile Number
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoFocus
                  autoComplete="off"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="9876543210"
                  maxLength={10}
                  className="w-full bg-white/80 border border-black/10 rounded-xl px-4 py-3 text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                  <Lock size={14} /> PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••••"
                  maxLength={8}
                  className="w-full bg-white/80 border border-black/10 rounded-xl px-4 py-3 text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition text-center text-lg tracking-[0.5em]"
                />
              </div>
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg px-3 py-2.5">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className={cn(
                  'w-full text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition shadow-lg disabled:opacity-60 disabled:cursor-not-allowed',
                  isAdmin
                    ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25'
                    : 'bg-teal-600 hover:bg-teal-500 shadow-teal-600/25'
                )}
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowRight size={18} />}
                {busy ? 'Logging in…' : isAdmin ? 'Admin Login' : 'Telecaller Login'}
              </button>

              <PwaInstallButton variant="light" />
            </form>

            <p className="text-center text-[11px] text-slate-400 mt-6">
              Role is verified after login — the wrong role cannot access. Data syncs securely to the Cloudflare D1 cloud
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
