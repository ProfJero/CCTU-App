import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  isAdmin: boolean
  isSuperAdmin: boolean
  /** Verified students (and staff) may post, comment, sell, book and show a live SRC card. */
  isVerified: boolean
  refreshProfile: () => Promise<void>
  signInWithStudentId: (studentId: string, password: string) => Promise<void>
  signInWithEmail: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      return
    }
    const { data, error } = await supabase.rpc('get_my_profile')
    if (!error && data) setProfile(data as Profile)
  }, [])

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'SIGNED_OUT') {
        // defer to avoid calling Supabase inside the auth callback lock
        setTimeout(() => void loadProfile(s), 0)
      }
      if (event === 'SIGNED_OUT') {
        qc.clear()
        // the cached feed page is personal-ish (shared devices): drop it on sign-out
        try { localStorage.removeItem('cctu.feedCache.v1') } catch { /* private mode */ }
      }
    })
    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile, qc])

  const value = useMemo<AuthState>(() => {
    const effectiveRole = profile?.is_suspended ? 'student' : profile?.role
    return {
      session,
      profile,
      loading,
      isAdmin: effectiveRole === 'admin' || effectiveRole === 'super_admin',
      isSuperAdmin: effectiveRole === 'super_admin',
      isVerified: effectiveRole === 'admin' || effectiveRole === 'super_admin' || profile?.verification_status === 'verified',
      refreshProfile: () => loadProfile(session),
      async signInWithStudentId(studentId, password) {
        const tokens = await api.studentLogin(studentId.trim(), password)
        const { error } = await supabase.auth.setSession(tokens)
        if (error) throw error
      },
      async signInWithEmail(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      },
      async signOut() {
        // stop this device's push notifications before the session goes away
        await import('../lib/push').then((m) => m.disablePush()).catch(() => {})
        await supabase.auth.signOut()
        setProfile(null)
      },
    }
  }, [session, profile, loading, loadProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
