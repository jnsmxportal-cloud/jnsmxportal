import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { startAutoUpdate } from './lib/autoUpdate'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './components/Toast'
import './index.css'

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-navy p-6 text-center">
          <div className="text-[17px] font-bold text-white">Something went wrong</div>
          <button
            onClick={() => window.location.reload()}
            className="rounded-xl bg-brand px-6 py-2.5 text-sm font-bold text-white"
          >
            Reload
          </button>
          <div className="max-w-[300px] text-[11px] leading-relaxed text-muted">
            {this.state.error.message}
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// new releases apply themselves; see lib/autoUpdate.ts for when a reload is held back
startAutoUpdate()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1 },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
