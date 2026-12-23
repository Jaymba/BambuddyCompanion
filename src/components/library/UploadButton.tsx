import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { errorText } from '../../api/actions'
import { getLibraryFiles, uploadLibraryFile } from '../../api/endpoints'
import { SessionExpiredError } from '../../api/errors'
import { queryKeys } from '../../api/queries'
import type { LibraryFile } from '../../api/types'
import { showToast } from '../../state/toasts'
import { useHoldUpdates } from '../../state/updates'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'

/** Cloudflare's proxy refuses request bodies over 100 MB on its free and Pro plans. */
const CLOUDFLARE_UPLOAD_LIMIT = 100 * 1024 * 1024

/**
 * "Upload from phone": picks a file, uploads it to Bambuddy's library (into
 * `folderId`, or the top level) with a progress bar, and hands back the new
 * library entry.
 */
export function UploadButton({
  folderId = null,
  onUploaded,
}: {
  folderId?: number | null
  onUploaded: (file: LibraryFile) => void
}) {
  const queryClient = useQueryClient()
  const [upload, setUpload] = useState<{ name: string; progress: number } | null>(null)
  useHoldUpdates(upload !== null)
  const [bigFile, setBigFile] = useState<File | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const start = async (file: File) => {
    setUpload({ name: file.name, progress: 0 })
    try {
      const uploaded = await uploadLibraryFile(
        file,
        (progress) => setUpload({ name: file.name, progress }),
        folderId,
      )
      // The upload answer is thin; the list entry has everything else.
      const fresh = await queryClient.fetchQuery({
        queryKey: queryKeys.libraryFiles,
        queryFn: getLibraryFiles,
        staleTime: 0,
      })
      const entry = fresh.find((f) => f.id === uploaded.id)
      showToast(`Uploaded ${file.name}`)
      if (entry) onUploaded(entry)
    } catch (err) {
      if (!(err instanceof SessionExpiredError)) showToast(errorText(err), 'danger')
    } finally {
      setUpload(null)
    }
  }

  const chosen = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = ''
    if (!file) return
    if (file.size > CLOUDFLARE_UPLOAD_LIMIT) setBigFile(file)
    else void start(file)
  }

  return (
    <>
      {upload ? (
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-4">
          <p className="truncate font-medium">Uploading {upload.name}…</p>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-[width]"
              style={{ width: `${Math.round(upload.progress * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`${buttonStyles.secondary} w-full`}
        >
          Upload from phone
        </button>
      )}
      {/* No `accept`: iOS doesn't know .3mf and would grey those files out. Bambuddy checks the type. */}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(event) => chosen(event.target.files?.[0])}
      />
      <ConfirmSheet
        open={bigFile !== null}
        title="Large file"
        confirmLabel="Upload anyway"
        onConfirm={() => bigFile && void start(bigFile)}
        onClose={() => setBigFile(null)}
      >
        <p>
          This file is over 100 MB. Cloudflare usually refuses uploads that big, so it may fail.
          Uploading it in Bambuddy on your home network always works.
        </p>
      </ConfirmSheet>
    </>
  )
}
