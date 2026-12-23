import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiError, SessionExpiredError } from './api/errors'
import { setupApi } from './api/setup'
import App from './App'
import './index.css'
import { startUpdates } from './state/updates'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Our own offline detection (OfflineError) drives the UI, so don't let
      // TanStack pause queries based on navigator.onLine.
      networkMode: 'always',
      retry: (failureCount, error) => {
        if (error instanceof SessionExpiredError) return false
        if (error instanceof ApiError && error.status < 500) return false
        return failureCount < 2
      },
    },
  },
})

startUpdates(queryClient)

void setupApi().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  )
})
