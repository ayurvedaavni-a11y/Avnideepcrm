import { FormEvent, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import PhoneCall from 'lucide-react/dist/esm/icons/phone-call'
import Lock from 'lucide-react/dist/esm/icons/lock'
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right'
import Loader2 from 'lucide-react/dist/esm/icons/loader-2'
import ShieldCheck from 'lucide-react/dist/esm/icons/shield-check'
import Users from 'lucide-react/dist/esm/icons/users'
import Lightbulb from 'lucide-react/dist/esm/icons/lightbulb'
import Moon from 'lucide-react/dist/esm/icons/moon'
import { cn } from '../lib/utils';
import { PwaInstallButton } from '../components/PwaInstallButton';
import logo from '../assets/logo.png';

type LoginRole = 'admin' | 'telecaller';

interface Props {
  onContinueOffline: () => void;
}

const FIREFLIES = [
  { left: '12%', top: '24%', delay: '0s' },
  { left: '26%', top: '62%', delay: '1.4s' },
  { left: '38%', top: '38%', delay: '2.6s' },
  { left: '58%', top: '70%', delay: '0.8s' },
  { left: '72%', top: '32%', delay: '3.2s' },
  { left: '84%', top: '58%', delay: '2s' },
];

export function Login({ onContinueOffline: _onContinueOffline }: Props) {
  const { login } = useAuth();
  const [role, setRole] = useState<LoginRole>('admin');
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // The lamp starts off — pulling the cord switches the room (and the card) on.
  const [lampOn, setLampOn] = useState(false);
  const [pull, setPull] = useState(0);
  const dragStart = useRef<number | null>(null);
  const mobileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (lampOn) {
      const t = setTimeout(() => mobileRef.current?.focus(), 380);
      return () => clearTimeout(t);
    }
  }, [lampOn]);

  const toggleLamp = () => setLampOn((v) => !v);

  const onCordDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStart.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onCordMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStart.current === null) return;
    setPull(Math.max(0, Math.min(150, e.clientY - dragStart.current)));
  };
  const onCordUp = () => {
    if (dragStart.current === null) return;
    const triggered = pull > 26;
    dragStart.current = null;
    setPull(0);
    if (triggered) toggleLamp();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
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
    <div className={cn('lamp-login font-sans', lampOn && 'on')}>
      <div className="lamp-fireflies" aria-hidden="true">
        {FIREFLIES.map((f) => (
          <span key={f.left + f.top} className="lamp-firefly" style={{ left: f.left, top: f.top, animationDelay: f.delay }} />
        ))}
      </div>

      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-6xl flex-col items-center justify-center gap-4 px-4 py-8 sm:gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)] lg:items-center lg:gap-14 lg:py-12">

        {/* ---------- Lamp ---------- */}
        <div className="lamp-stage">
          <div className="lamp-head">
            <div className="lamp-bulb" />
          </div>
          <div className="lamp-beam" />
          <div className="lamp-stem" />
          <div className="lamp-base" />

          <button
            type="button"
            className="lamp-cord"
            aria-label={lampOn ? 'Switch the lamp off' : 'Pull the cord to switch the lamp on'}
            onPointerDown={onCordDown}
            onPointerMove={onCordMove}
            onPointerUp={onCordUp}
            onPointerCancel={onCordUp}
            onClick={toggleLamp}
          >
            <span
              className="lamp-handle"
              style={{ transform: `translateY(${pull}px)`, transition: pull ? 'none' : 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
          </button>

          <button type="button" onClick={toggleLamp} className="lamp-switch">
            {lampOn ? <Moon size={13} /> : <Lightbulb size={13} className="text-[#d9f1e6]" />}
            {lampOn ? 'Switch off' : 'Turn on the light'}
          </button>
        </div>

        {/* ---------- Sign-in card ---------- */}
        <div className="lamp-card">
          <div className={cn('transition-opacity duration-500', !lampOn && 'opacity-0')}>
            <div className="flex items-center gap-3">
              <img src={logo} alt="AVNIDEEP logo" draggable={false} className="h-11 w-11 rounded-xl bg-white/95 object-contain p-1 shadow-lg shadow-black/40" />
              <div className="min-w-0">
                <p className="text-[14px] font-black leading-none tracking-[0.16em] text-[#f2fbf6]">
                  AVNIDEEP<span className="text-[#a9e9cf]">CRM</span>
                </p>
                <p className="mt-1 text-[9px] font-bold tracking-[0.3em] text-[#8fbfa9]">PRO EDITION</p>
              </div>
            </div>

            <h1 className="mt-5 text-[22px] font-extrabold tracking-tight text-[#f2fbf6]">Welcome back</h1>
            <p className="mt-1 text-[12.5px] text-[#9fb0a8]">Sign in to your workspace — pick your role first.</p>

            {/* Role selector (no signup here: accounts are created by the admin) */}
            <div className="lamp-role mt-5" role="tablist" aria-label="Login role">
              <button
                type="button"
                role="tab"
                aria-selected={isAdmin}
                onClick={() => { setRole('admin'); setError(''); }}
                className={cn('lamp-role-btn', isAdmin && 'is-active')}
              >
                <ShieldCheck size={14} /> Admin
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isAdmin}
                onClick={() => { setRole('telecaller'); setError(''); }}
                className={cn('lamp-role-btn', !isAdmin && 'is-active')}
              >
                <Users size={14} /> Telecaller
              </button>
            </div>

            <form onSubmit={handleSubmit} autoComplete="off" className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8fbfa9]">
                  <PhoneCall size={11} /> Mobile number
                </label>
                <input
                  ref={mobileRef}
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="9876543210"
                  maxLength={10}
                  disabled={!lampOn}
                  className="lamp-input w-full rounded-xl px-3.5 py-3 text-[14px] tracking-wide text-[#f2fbf6] outline-none transition"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8fbfa9]">
                  <Lock size={11} /> PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••••"
                  maxLength={8}
                  disabled={!lampOn}
                  className="lamp-input w-full rounded-xl px-3.5 py-3 text-center text-[16px] tracking-[0.5em] text-[#f2fbf6] outline-none transition"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-[rgba(232,130,60,0.35)] bg-[rgba(232,130,60,0.14)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#f3c9a6]">
                  {error}
                </div>
              )}

              <button type="submit" disabled={busy} className="lamp-submit">
                {busy ? <Loader2 size={17} className="animate-spin" /> : <ArrowRight size={17} />}
                {busy ? 'Logging in…' : isAdmin ? 'Admin Login' : 'Telecaller Login'}
              </button>
            </form>

            <div className="mt-3.5">
              <PwaInstallButton variant="dark" />
            </div>

            <p className="mt-4 flex items-start gap-1.5 text-[10px] leading-snug text-[#7f938a]">
              <ShieldCheck size={12} className="mt-0.5 shrink-0 text-[#8fbfa9]" />
              Role login ke baad verify hota hai — galat role se access nahi milta. Data Cloudflare D1 par secure sync hota hai.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
