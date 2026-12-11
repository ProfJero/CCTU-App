import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Icon, Spinner, useToast } from '../components/ui'
import { supabase, friendlyError } from '../lib/supabase'
import { LEVELS, normalizeStudentId, SCHOOLS, STUDENT_ID_HINT, STUDENT_ID_PLACEHOLDER, STUDENT_ID_RE } from '../lib/utils'

const STEPS = ['Sync records', 'Verify gateway', 'Load modules', 'Almost ready']

/** The original animated loading screen, shown while the session is restored. */
export function SplashScreen() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 350)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#f5f7fe]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-primary-fixed opacity-30 blur-[80px]" />
        <div className="absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-secondary-fixed opacity-30 blur-[80px]" />
      </div>
      <div className="relative z-10 flex max-w-[260px] flex-col items-center px-5 text-center animate-rise">
        <img src="/images/logo.png" alt="CCTU Crest" className="mb-3 h-24 w-24 object-contain animate-soft-pulse" />
        <h1 className="text-[18px] font-extrabold tracking-tight text-primary">Cape Coast Tech. Univ.</h1>
        <p className="mt-0.5 text-[13px] font-semibold text-tertiary-container">SRC Official App</p>
        <div className="mb-2 mt-5 h-1 w-[180px] overflow-hidden rounded-full bg-surface-container-highest">
          <div className="h-full rounded-full bg-secondary-container transition-all duration-300" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <p className="text-[9px] font-bold uppercase tracking-wider text-on-surface-variant">{STEPS[step]}</p>
        <p className="mt-4 text-[9px] italic text-outline">Empowering Excellence</p>
      </div>
    </div>
  )
}

function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f5f7fe] p-3">
      <div className="w-full max-w-[400px] animate-rise">
        <div className="mb-4 flex flex-col items-center">
          <img src="/images/logo.png" alt="CCTU crest" className="mb-1.5 h-16 w-16 object-contain drop-shadow-sm" />
          <h1 className="text-lg font-extrabold text-primary">{title}</h1>
          <p className="text-[11px] text-on-surface-variant">{subtitle}</p>
        </div>
        <div className="compact-card p-5 shadow-sm">{children}</div>
        {footer && <div className="mt-4 text-center text-[11px] text-on-surface-variant">{footer}</div>}
        <p className="mt-3 text-center text-[9px] text-outline">© {new Date().getFullYear()} CCTU SRC</p>
      </div>
      <div className="fixed bottom-0 left-0 h-0.5 w-full bg-gradient-to-r from-primary-container via-secondary-container to-primary-container" />
    </div>
  )
}

/** Label + icon wrapper. `htmlFor` must match the input's id so the label is announced and clickable. */
function Field({ label, icon, htmlFor, children, right }: { label: string; icon: string; htmlFor: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={htmlFor} className="label">{label}</label>
        {right}
      </div>
      <div className="relative">
        <Icon name={icon} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-outline" />
        {children}
      </div>
    </div>
  )
}

function PasswordInput({ id, value, onChange, autoComplete, placeholder = '••••••••' }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; placeholder?: string }) {
  const [show, setShow] = useState(false)
  return (
    <>
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} className="input pl-9 pr-10" placeholder={placeholder} autoComplete={autoComplete} required minLength={8} maxLength={128} />
      <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 text-outline">
        <Icon name={show ? 'visibility_off' : 'visibility'} className="text-base" />
      </button>
    </>
  )
}

function GoogleButton({ label }: { label: string }) {
  const toast = useToast()
  return (
    <button
      type="button"
      onClick={async () => {
        const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/home` } })
        if (error) toast(/provider is not enabled/i.test(error.message) ? 'Google sign-in is not enabled yet.' : friendlyError(error), true)
      }}
      className="btn-outline w-full !py-2 text-xs"
    >
      <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
      {label}
    </button>
  )
}

const Or = () => (
  <div className="my-3 flex items-center gap-2">
    <div className="h-px flex-1 bg-outline-variant" />
    <span className="text-[8px] uppercase tracking-wide text-outline">Or</span>
    <div className="h-px flex-1 bg-outline-variant" />
  </div>
)

export function LoginPage() {
  const { session, signInWithEmail, signInWithStudentId } = useAuth()
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/home'
  if (session) return <Navigate to={from} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (id.includes('@')) await signInWithEmail(id, pw)
      else {
        const sid = normalizeStudentId(id)
        if (!STUDENT_ID_RE.test(sid)) throw new Error(`${STUDENT_ID_HINT}, or your email address.`)
        await signInWithStudentId(sid, pw)
      }
      toast('Welcome back!')
      navigate(from, { replace: true })
    } catch (err) {
      toast(friendlyError(err), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Welcome Back" subtitle="CCTU Student Portal" footer={<>New student? <Link to="/register" className="font-extrabold text-primary hover:underline">Register</Link></>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Student ID or Email" icon="badge" htmlFor="login-id">
          <input id="login-id" value={id} onChange={(e) => setId(e.target.value)} className="input pl-9" placeholder={`${STUDENT_ID_PLACEHOLDER} or email`} autoComplete="username" required maxLength={254} />
        </Field>
        <Field label="Password" icon="lock" htmlFor="login-password" right={<Link to="/forgot-password" className="text-[10px] font-semibold text-secondary">Forgot?</Link>}>
          <PasswordInput id="login-password" value={pw} onChange={setPw} autoComplete="current-password" />
        </Field>
        <button type="submit" disabled={busy} className="btn-gold w-full !font-extrabold">
          {busy ? <Spinner className="h-4 w-4" /> : <>Login <Icon name="arrow_forward" className="text-base" /></>}
        </button>
      </form>
      <Or />
      <GoogleButton label="Sign in with Google" />
    </AuthLayout>
  )
}

export function RegisterPage() {
  const { session } = useAuth()
  const [f, setF] = useState({ name: '', sid: '', email: '', pw: '', pw2: '', terms: false })
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  if (session) return <Navigate to="/home" replace />
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((p) => ({ ...p, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const sid = normalizeStudentId(f.sid)
    if (!STUDENT_ID_RE.test(sid)) return toast(`${STUDENT_ID_HINT}.`, true)
    if (f.pw.length < 8 || !/[A-Za-z]/.test(f.pw) || !/\d/.test(f.pw)) return toast('Password: at least 8 characters with letters and numbers.', true)
    if (f.pw !== f.pw2) return toast('Passwords do not match', true)
    if (!f.terms) return toast('Please accept the community guidelines.', true)
    setBusy(true)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: f.email.trim().toLowerCase(),
        password: f.pw,
        options: { data: { full_name: f.name.trim(), student_id: sid }, emailRedirectTo: `${location.origin}/home` },
      })
      if (error) throw error
      if (data.session) {
        toast(`🎉 Welcome, ${f.name.split(' ')[0]}!`)
        navigate('/onboarding', { replace: true })
      } else setSent(true)
    } catch (err) {
      toast(friendlyError(err), true)
    } finally {
      setBusy(false)
    }
  }

  if (sent)
    return (
      <AuthLayout title="Check your email" subtitle="One last step">
        <div className="text-center">
          <Icon name="mark_email_read" className="text-5xl text-primary-container" />
          <p className="mt-2 text-sm text-on-surface-variant">We sent a confirmation link to <b>{f.email}</b>. Open it to activate your account, then log in with your Student ID.</p>
          <Link to="/login" className="btn-gold mt-4 w-full">Go to login</Link>
        </div>
      </AuthLayout>
    )

  return (
    <AuthLayout title="Create Account" subtitle="Join the CCTU community" footer={<>Already have an account? <Link to="/login" className="font-extrabold text-primary hover:underline">Login</Link></>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Full Name" icon="person" htmlFor="reg-name">
          <input id="reg-name" value={f.name} onChange={(e) => set('name')(e.target.value)} className="input pl-9" placeholder="John Doe" required minLength={2} maxLength={120} autoComplete="name" />
        </Field>
        <Field label="Student ID" icon="badge" htmlFor="reg-sid">
          <input id="reg-sid" inputMode="numeric" pattern="[0-9]{8,12}" title={STUDENT_ID_HINT} aria-describedby="reg-sid-hint" value={f.sid} onChange={(e) => set('sid')(e.target.value)} className="input pl-9" placeholder={STUDENT_ID_PLACEHOLDER} required maxLength={14} />
        </Field>
        <p id="reg-sid-hint" className="-mt-2 text-[10px] text-outline">{STUDENT_ID_HINT}. Sign up with your @cctu.edu.gh email to be verified instantly.</p>
        <Field label="Email" icon="alternate_email" htmlFor="reg-email">
          <input id="reg-email" type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} className="input pl-9" placeholder="username@cctu.edu.gh" required maxLength={254} autoComplete="email" />
        </Field>
        <Field label="Password" icon="lock" htmlFor="reg-password">
          <PasswordInput id="reg-password" value={f.pw} onChange={set('pw')} autoComplete="new-password" placeholder="8+ characters, letters & numbers" />
        </Field>
        <Field label="Confirm Password" icon="lock_clock" htmlFor="reg-password2">
          <input id="reg-password2" type="password" value={f.pw2} onChange={(e) => set('pw2')(e.target.value)} className="input pl-9" required autoComplete="new-password" />
        </Field>
        <label htmlFor="reg-terms" className="flex items-start gap-2 text-[11px] text-on-surface-variant">
          <input id="reg-terms" type="checkbox" checked={f.terms} onChange={(e) => set('terms')(e.target.checked)} className="mt-0.5 accent-primary-container" />
          <span>I agree to the <Link to="/guidelines" className="font-bold text-primary underline">community guidelines</Link> and the <Link to="/guidelines#privacy" className="font-bold text-primary underline">privacy notice</Link>.</span>
        </label>
        <button type="submit" disabled={busy} className="btn-gold w-full !font-extrabold">
          {busy ? <Spinner className="h-4 w-4" /> : <>Register <Icon name="arrow_forward" className="text-base" /></>}
        </button>
      </form>
      <Or />
      <GoogleButton label="Sign up with Google" />
    </AuthLayout>
  )
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  return (
    <AuthLayout title="Reset password" subtitle="We’ll email you a secure link" footer={<Link to="/login" className="font-extrabold text-primary">Back to login</Link>}>
      {done ? (
        <p className="text-center text-sm text-on-surface-variant">If an account exists for <b>{email}</b>, a reset link is on its way. Check your inbox and spam folder.</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` })
            setBusy(false)
            // Always show the same message so account existence isn't revealed
            if (error && /rate limit/i.test(error.message)) return toast(friendlyError(error), true)
            setDone(true)
          }}
        >
          <Field label="Email address" icon="alternate_email" htmlFor="forgot-email">
            <input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input pl-9" required autoComplete="email" />
          </Field>
          <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Send reset link'}</button>
        </form>
      )}
    </AuthLayout>
  )
}

export function ResetPasswordPage() {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  const { session } = useAuth()
  return (
    <AuthLayout title="Choose a new password" subtitle="Make it strong and unique">
      {!session ? (
        <p className="text-center text-sm text-on-surface-variant">This link is invalid or has expired. <Link to="/forgot-password" className="font-bold text-primary">Request a new one</Link>.</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (pw.length < 8 || !/\d/.test(pw)) return toast('At least 8 characters including a number.', true)
            setBusy(true)
            const { error } = await supabase.auth.updateUser({ password: pw })
            setBusy(false)
            if (error) return toast(friendlyError(error), true)
            toast('Password updated')
            navigate('/home', { replace: true })
          }}
        >
          <Field label="New password" icon="lock" htmlFor="new-password">
            <PasswordInput id="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
          </Field>
          <button className="btn-gold w-full" disabled={busy}>Update password</button>
        </form>
      )}
    </AuthLayout>
  )
}

/** Shown once after Google sign-up (no student ID yet) or to fill in school details. */
export function OnboardingPage() {
  const { profile, refreshProfile } = useAuth()
  const [f, setF] = useState({ name: profile?.full_name ?? '', sid: profile?.student_id ?? '', school: profile?.school ?? '', dept: profile?.department ?? '', level: profile?.level ?? '' })
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  const depts = SCHOOLS.find((s) => s.key === f.school)?.departments ?? []
  return (
    <AuthLayout title="Complete your profile" subtitle="So we can personalise your timetable and feed">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const sid = normalizeStudentId(f.sid)
          if (!profile?.student_id && !STUDENT_ID_RE.test(sid)) return toast(`${STUDENT_ID_HINT}.`, true)
          setBusy(true)
          const { data, error } = await supabase.rpc('complete_profile', { p_student_id: profile?.student_id ?? sid, p_full_name: f.name, p_school: f.school || null, p_department: f.dept || null, p_level: f.level || null })
          setBusy(false)
          if (error) return toast(friendlyError(error), true)
          await refreshProfile()
          if (data === 'disputed') toast('That student ID is already linked to another account. You can use the app while the SRC sorts it out; see Profile → Get verified.', true)
          navigate('/home', { replace: true })
        }}
      >
        <Field label="Full Name" icon="person" htmlFor="ob-name">
          <input id="ob-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="input pl-9" required maxLength={120} />
        </Field>
        <Field label="Student ID" icon="badge" htmlFor="ob-sid">
          <input id="ob-sid" inputMode="numeric" pattern="[0-9]{8,12}" title={STUDENT_ID_HINT} placeholder={STUDENT_ID_PLACEHOLDER} value={f.sid} disabled={!!profile?.student_id} onChange={(e) => setF({ ...f, sid: e.target.value })} className="input pl-9 disabled:opacity-60" required maxLength={14} />
        </Field>
        <div>
          <label htmlFor="ob-school" className="label">School</label>
          <select id="ob-school" className="input" value={f.school} onChange={(e) => setF({ ...f, school: e.target.value, dept: '' })}>
            <option value="">Select school</option>
            {SCHOOLS.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="ob-dept" className="label">Department</label>
            <select id="ob-dept" className="input" value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })} disabled={!f.school}>
              <option value="">Select</option>
              {depts.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ob-level" className="label">Level</label>
            <select id="ob-level" className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
              <option value="">Select</option>
              {LEVELS.map((l) => <option key={l} value={l}>Level {l}</option>)}
            </select>
          </div>
        </div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Continue'}</button>
        <button type="button" className="btn-ghost w-full text-xs" onClick={() => navigate('/home')} disabled={!profile?.student_id && !profile?.pending_student_id}>Skip for now</button>
      </form>
    </AuthLayout>
  )
}
