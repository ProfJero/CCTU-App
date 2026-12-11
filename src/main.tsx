import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { config as faConfig } from '@fortawesome/fontawesome-svg-core'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './components/ui'
import { installGlobalErrorHandlers } from './lib/track'
import './lib/pwa'
import './index.css'

// Icon sizing lives in index.css (.icon / .svg-inline--fa): no runtime <style> injection, no 33 KB FA stylesheet.
faConfig.autoAddCss = false
installGlobalErrorHandlers()
registerSW({ immediate: true })

// Conservative defaults keep Supabase request counts low on the free tier.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, gcTime: 30 * 60_000, retry: 1, refetchOnWindowFocus: false },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
