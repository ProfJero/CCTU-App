import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { AppShell } from './components/AppShell'
import { countPageView } from './components/InstallPrompt'
import { Icon, Spinner } from './components/ui'
import { reportError, track } from './lib/track'
import { ForgotPasswordPage, LoginPage, OnboardingPage, RegisterPage, ResetPasswordPage, SplashScreen } from './pages/Auth'
import HomePage, { NewsDetailPage } from './pages/Home'

// Everything beyond the home screen is code-split so the first load stays small on mobile data.
const Community = lazy(() => import('./pages/community/Community'))
const CommunityRedirect = lazy(() => import('./pages/community/Community').then((m) => ({ default: m.CommunityRedirect })))
const SocialHub = lazy(() => import('./pages/community/SocialHub'))
const LostFound = lazy(() => import('./pages/community/LostFound'))
const MarketplaceRoute = lazy(() => import('./pages/community/Community').then((m) => ({ default: m.MarketplaceRoute })))
const Executives = lazy(() => import('./pages/community/Community').then((m) => ({ default: m.Executives })))
const CardPage = lazy(() => import('./pages/Card'))
const LeavePage = lazy(() => import('./pages/Card').then((m) => ({ default: m.LeavePage })))
const Settings = lazy(() => import('./pages/Settings'))
const PostPage = lazy(() => import('./pages/community/SocialHub').then((m) => ({ default: m.PostPage })))
const Toolkit = lazy(() => import('./pages/toolkit/Toolkit'))
const Timetable = lazy(() => import('./pages/toolkit/Timetable'))
const Resources = lazy(() => import('./pages/toolkit/Resources'))
const Gpa = lazy(() => import('./pages/toolkit/Gpa'))
const Hostels = lazy(() => import('./pages/Hostels'))
const Events = lazy(() => import('./pages/Events'))
const Voice = lazy(() => import('./pages/Voice'))
const Profile = lazy(() => import('./pages/Profile'))
const Clubs = lazy(() => import('./pages/Campus').then((m) => ({ default: m.ClubsPage })))
const Documents = lazy(() => import('./pages/Campus').then((m) => ({ default: m.DocumentsPage })))
const Directory = lazy(() => import('./pages/Campus').then((m) => ({ default: m.DirectoryPage })))
const Guidelines = lazy(() => import('./pages/Campus').then((m) => ({ default: m.GuidelinesPage })))
const NotFound = lazy(() => import('./pages/Campus').then((m) => ({ default: m.NotFoundPage })))
const Admin = lazy(() => import('./admin/AdminPage'))
const Dev = lazy(() => import('./dev/DevDashboard'))
const Connect = lazy(() => import('./pages/Connect'))

const PAGE_METRICS: Record<string, string> = {
  toolkit: 'page_toolkit', hostels: 'page_hostels', documents: 'page_documents', events: 'page_events',
  voice: 'page_voice', admin: 'page_admin', dev: 'page_dev',
}

function Loader() {
  return <div className="grid min-h-[40vh] place-items-center"><Spinner className="h-8 w-8 text-primary" /></div>
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) {
    // A new deploy invalidates old lazy chunks: reload once to pick up the new version.
    if (/dynamically imported module|Importing a module script failed|Failed to fetch/i.test(error.message) && !sessionStorage.getItem('cctu_reloaded')) {
      sessionStorage.setItem('cctu_reloaded', '1')
      location.reload()
      return
    }
    reportError(error, 'react')
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-[60vh] place-items-center p-6 text-center">
        <div>
          <Icon name="sentiment_dissatisfied" className="text-5xl text-outline" />
          <h1 className="mt-2 text-lg font-extrabold text-primary">Something went wrong</h1>
          <p className="text-sm text-on-surface-variant">The problem has been reported to the developers.</p>
          <button className="btn-navy mt-4" onClick={() => { this.setState({ error: null }); location.reload() }}>Reload</button>
        </div>
      </div>
    )
  }
}

/** Signed-in users only; first-time users must finish their profile. */
function RequireAuth() {
  const { session, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <SplashScreen />
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  // A student whose ID is in dispute (pending_student_id) can still use the app while an admin resolves it.
  if (profile && !profile.student_id && !profile.pending_student_id && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />
  return <Outlet />
}

function RequireRole({ role }: { role: 'admin' | 'super_admin' }) {
  const { isAdmin, isSuperAdmin, profile } = useAuth()
  if (!profile) return <Loader />
  const ok = role === 'admin' ? isAdmin : isSuperAdmin
  return ok ? <Outlet /> : <Navigate to="/home" replace />
}

/** Unknown URLs: inside the app shell when signed in, a plain page otherwise. Never a silent redirect to login. */
function MaybeShell() {
  const { session, loading } = useAuth()
  if (loading) return <SplashScreen />
  if (session) return <AppShell />
  return (
    <div className="min-h-dvh bg-background px-4 py-8">
      <Outlet />
    </div>
  )
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { loading } = useAuth()
  return loading ? <SplashScreen /> : <>{children}</>
}

function Analytics() {
  const { pathname } = useLocation()
  const { session } = useAuth()
  useEffect(() => { if (session) track('session') }, [session])
  useEffect(() => {
    const m = PAGE_METRICS[pathname.split('/')[1]]
    if (m && session) track(m)
    window.scrollTo(0, 0)
    countPageView()
  }, [pathname, session])
  useEffect(() => {
    const onInstall = () => track('install')
    window.addEventListener('appinstalled', onInstall)
    return () => window.removeEventListener('appinstalled', onInstall)
  }, [])
  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <Analytics />
      <ErrorBoundary>
        <Suspense fallback={<Loader />}>
          <Routes>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
            <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/guidelines" element={<Guidelines />} />
            <Route path="/privacy" element={<Navigate to="/guidelines#privacy" replace />} />
            <Route path="/c/:code" element={<CardPage />} />
            <Route path="/out" element={<LeavePage />} />
            <Route element={<RequireAuth />}>
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route element={<AppShell />}>
                <Route path="/home" element={<HomePage />} />
                <Route path="/news/:id" element={<NewsDetailPage />} />
                <Route path="/community" element={<Community />}>
                  <Route index element={<CommunityRedirect />} />
                  <Route path="social" element={<SocialHub />} />
                  <Route path="lost-found" element={<LostFound />} />
                  <Route path="marketplace" element={<MarketplaceRoute />} />
                  <Route path="executives" element={<Executives />} />
                  <Route path="*" element={<CommunityRedirect />} />
                </Route>
                <Route path="/post/:id" element={<PostPage />} />
                <Route path="/toolkit" element={<Toolkit />} />
                <Route path="/toolkit/timetable" element={<Timetable />} />
                <Route path="/toolkit/past-questions" element={<Resources kind="past_question" />} />
                <Route path="/toolkit/materials" element={<Resources kind="material" />} />
                <Route path="/toolkit/gpa" element={<Gpa />} />
                <Route path="/hostels" element={<Hostels />} />
                <Route path="/events" element={<Events />} />
                <Route path="/clubs" element={<Clubs />} />
                <Route path="/documents" element={<Documents />} />
                <Route path="/voice" element={<Voice />} />
                <Route path="/directory" element={<Directory />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/connect" element={<Connect />} />
                <Route element={<RequireRole role="admin" />}>
                  <Route path="/admin" element={<Admin />} />
                </Route>
                <Route element={<RequireRole role="super_admin" />}>
                  <Route path="/dev" element={<Dev />} />
                </Route>
              </Route>
            </Route>
            <Route element={<MaybeShell />}>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
