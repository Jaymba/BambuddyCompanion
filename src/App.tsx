import { useEffect, useState } from 'react'
import { usePrinters } from './api/queries'
import { AboutSheet } from './components/AboutSheet'
import { AmsView } from './components/ams/AmsView'
import { Card } from './components/Card'
import { ComingSoon } from './components/ComingSoon'
import { Header } from './components/Header'
import { LibraryView } from './components/library/LibraryView'
import { NewPrintView } from './components/newprint/NewPrintView'
import { NotificationsSheet } from './components/notifications/NotificationsSheet'
import { OfflineBanner } from './components/OfflineBanner'
import { PrinterView } from './components/printer/PrinterView'
import { QueueView } from './components/queue/QueueView'
import { SessionExpired } from './components/SessionExpired'
import { type Tab, TabBar } from './components/TabBar'
import { TrainingSheet } from './components/training/TrainingSheet'
import { Toasts } from './components/ui/Toasts'
import { useLiveUpdates } from './live/useLiveUpdates'
import { useStoredState } from './lib/storage'
import type { LibraryFile } from './api/types'
import { useConnection } from './state/connection'
import { useHoldUpdates } from './state/updates'

const isPrinterId = (value: unknown) => value === null || typeof value === 'number'

export default function App() {
  useLiveUpdates()
  const sessionExpired = useConnection((s) => s.api === 'session-expired')
  const printers = usePrinters()
  const [tab, setTab] = useState<Tab>('printer')
  const [aboutOpen, setAboutOpen] = useState(false)
  const [trainingOpen, setTrainingOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  /**
   * A print being set up from the Library (Print…). It takes the Library tab's
   * place until it's queued or cancelled, and stays mounted on other tabs so a
   * half-finished print survives a look at the camera. The key restarts the steps.
   */
  const [printSeed, setPrintSeed] = useState<{ file: LibraryFile; key: number } | null>(null)
  // An update's reload would lose it.
  useHoldUpdates(printSeed !== null)
  /** The job just queued, highlighted in the queue for a moment. */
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

  const list = printers.data ?? []
  const printer = list.find((p) => p.id === storedPrinterId) ?? list[0]
  const noPrinter = printers.isPending ? (
    <p className="text-center text-muted">Connecting to Bambuddy…</p>
  ) : printers.isError ? (
    <Card title="Bambuddy" tone="danger">
      <p className="text-muted">{printers.error.message}</p>
    </Card>
  ) : (
    <ComingSoon title="No printers">
      Bambuddy has no printers yet. Add one in Bambuddy, then come back.
    </ComingSoon>
  )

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
          (printer ? <PrinterView key={printer.id} printer={printer} /> : noPrinter)}
        {tab === 'queue' && <QueueView highlightId={highlightId} />}
        {tab === 'library' && (
          // Kept mounted under a print being set up, so Cancel returns to the same folder.
          <div hidden={printSeed !== null}>
            <LibraryView
              printerModel={printer?.model ?? null}
              onPrint={(file) => {
                setPrintSeed({ file, key: Date.now() })
                window.scrollTo(0, 0)
              }}
            />
          </div>
        )}
        {printSeed && printer && (
          <div hidden={tab !== 'library'}>
            <NewPrintView
              key={printSeed.key}
              file={printSeed.file}
              printers={list}
              defaultPrinterId={printer.id}
              onQueued={(id) => {
                setPrintSeed(null)
                setHighlightId(id)
                setTab('queue')
              }}
              onClose={() => setPrintSeed(null)}
            />
          </div>
        )}
        {tab === 'ams' && (printer ? <AmsView key={printer.id} printer={printer} /> : noPrinter)}
      </main>

      <Toasts />
      <TabBar tab={tab} onChange={setTab} />
      <AboutSheet
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        onOpenNotifications={() => {
          setAboutOpen(false)
          setNotificationsOpen(true)
        }}
        onOpenTraining={() => {
          setAboutOpen(false)
          setTrainingOpen(true)
        }}
      />
      <NotificationsSheet open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
      <TrainingSheet open={trainingOpen} onClose={() => setTrainingOpen(false)} />
    </div>
  )
}
