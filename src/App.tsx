import { useEffect, useState } from 'react'
import { usePrinters } from './api/queries'
import { AboutSheet } from './components/AboutSheet'
import { Card } from './components/Card'
import { ComingSoon } from './components/ComingSoon'
import { Header } from './components/Header'
import { LibraryView } from './components/library/LibraryView'
import { NewPrintView } from './components/newprint/NewPrintView'
import { OfflineBanner } from './components/OfflineBanner'
import { PrinterView } from './components/printer/PrinterView'
import { QueueView } from './components/queue/QueueView'
import { SessionExpired } from './components/SessionExpired'
import { type Tab, TabBar } from './components/TabBar'
import { Toasts } from './components/ui/Toasts'
import { useLiveUpdates } from './live/useLiveUpdates'
import { useStoredState } from './lib/storage'
import type { LibraryFile } from './api/types'
import { useConnection } from './state/connection'

const isPrinterId = (value: unknown) => value === null || typeof value === 'number'

export default function App() {
  useLiveUpdates()
  const sessionExpired = useConnection((s) => s.api === 'session-expired')
  const printers = usePrinters()
  const [tab, setTab] = useState<Tab>('printer')
  const [aboutOpen, setAboutOpen] = useState(false)
  // Kept mounted once opened, so a half-finished new print survives a look at the camera.
  const [newOpened, setNewOpened] = useState(false)
  /** A file to start the New tab with (Print… in the Library); the key restarts the steps. */
  const [printSeed, setPrintSeed] = useState<{ file: LibraryFile; key: number } | null>(null)
  /** The job just queued from the New tab, highlighted in the queue for a moment. */
  const [highlightId, setHighlightId] = useState<number | null>(null)

  useEffect(() => {
    if (highlightId === null) return
    const timer = window.setTimeout(() => setHighlightId(null), 6000)
    return () => window.clearTimeout(timer)
  }, [highlightId])
  const [storedPrinterId, setPrinterId] = useStoredState<number | null>(
    'printer',
    null,
    isPrinterId,
  )

  if (sessionExpired) return <SessionExpired />

  const showTab = (next: Tab) => {
    if (next === 'new') setNewOpened(true)
    setTab(next)
  }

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
        {tab === 'queue' && <QueueView highlightId={highlightId} />}
        {tab === 'library' && (
          <LibraryView
            printerModel={printer?.model ?? null}
            onPrint={(file) => {
              setPrintSeed({ file, key: Date.now() })
              showTab('new')
            }}
          />
        )}
        {newOpened && printer && (
          <div hidden={tab !== 'new'}>
            <NewPrintView
              key={printSeed?.key ?? 'new'}
              initialFile={printSeed?.file ?? null}
              printers={list}
              defaultPrinterId={printer.id}
              onQueued={(id) => {
                setHighlightId(id)
                setTab('queue')
              }}
            />
          </div>
        )}
      </main>

      <Toasts />
      <TabBar tab={tab} onChange={showTab} />
      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}
