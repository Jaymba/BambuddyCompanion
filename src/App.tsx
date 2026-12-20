import { usePrinters } from './api/queries'
import { BambuddyCard } from './components/BambuddyCard'
import { ConnectionPill } from './components/ConnectionPill'
import { OfflineBanner } from './components/OfflineBanner'
import { PrinterCard } from './components/PrinterCard'
import { SessionExpired } from './components/SessionExpired'
import { IS_MOCK } from './config'
import { useLiveUpdates } from './live/useLiveUpdates'
import { useConnection } from './state/connection'

export default function App() {
  useLiveUpdates()
  const sessionExpired = useConnection((s) => s.api === 'session-expired')
  const printers = usePrinters()

  if (sessionExpired) return <SessionExpired />

  return (
    <div className="min-h-dvh">
      <header className="pt-safe px-safe sticky top-0 z-10 border-b border-line bg-canvas/85 pb-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <h1 className="text-xl font-semibold">
            Bambuddy Go
            {IS_MOCK && <span className="ml-2 text-sm font-normal text-warn">mock</span>}
          </h1>
          <ConnectionPill />
        </div>
      </header>

      <main className="px-safe pb-safe mx-auto max-w-xl space-y-4 pt-4">
        <OfflineBanner />
        <BambuddyCard />
        {printers.data?.map((printer) => (
          <PrinterCard key={printer.id} printer={printer} />
        ))}
        <p className="pt-2 text-center text-xs text-muted">
          v{__APP_VERSION__} · built {new Date(__BUILD_TIME__).toLocaleString()}
        </p>
      </main>
    </div>
  )
}
