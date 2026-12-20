import { useState } from 'react'
import { usePrinters } from './api/queries'
import { AboutSheet } from './components/AboutSheet'
import { Card } from './components/Card'
import { ComingSoon } from './components/ComingSoon'
import { Header } from './components/Header'
import { OfflineBanner } from './components/OfflineBanner'
import { PrinterView } from './components/printer/PrinterView'
import { SessionExpired } from './components/SessionExpired'
import { type Tab, TabBar } from './components/TabBar'
import { useLiveUpdates } from './live/useLiveUpdates'
import { useStoredState } from './lib/storage'
import { useConnection } from './state/connection'

const isPrinterId = (value: unknown) => value === null || typeof value === 'number'

export default function App() {
  useLiveUpdates()
  const sessionExpired = useConnection((s) => s.api === 'session-expired')
  const printers = usePrinters()
  const [tab, setTab] = useState<Tab>('printer')
  const [aboutOpen, setAboutOpen] = useState(false)
  const [storedPrinterId, setPrinterId] = useStoredState<number | null>(
    'printer',
    null,
    isPrinterId,
  )

  if (sessionExpired) return <SessionExpired />

  const list = printers.data ?? []
  const printer = list.find((p) => p.id === storedPrinterId) ?? list[0]

  return (
    <div className="min-h-dvh">
      <Header
        printers={list}
        printer={printer}
        onSelectPrinter={setPrinterId}
        onOpenAbout={() => setAboutOpen(true)}
      />

      <main className="px-safe pb-tabbar mx-auto max-w-xl space-y-4 pt-4">
        <OfflineBanner />
        {tab === 'printer' &&
          (printer ? (
            <PrinterView key={printer.id} printer={printer} />
          ) : printers.isPending ? (
            <p className="text-center text-muted">Connecting to Bambuddy…</p>
          ) : printers.isError ? (
            <Card title="Bambuddy" tone="danger">
              <p className="text-muted">{printers.error.message}</p>
            </Card>
          ) : (
            <ComingSoon title="No printers">
              Bambuddy has no printers yet. Add one in Bambuddy, then come back.
            </ComingSoon>
          ))}
        {tab === 'queue' && (
          <ComingSoon title="Queue">
            The queue arrives in the next update. Until then, use Bambuddy.
          </ComingSoon>
        )}
        {tab === 'new' && (
          <ComingSoon title="New print">
            Starting prints from your phone arrives in a later update. Until then, use Bambuddy.
          </ComingSoon>
        )}
      </main>

      <TabBar tab={tab} onChange={setTab} />
      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}
