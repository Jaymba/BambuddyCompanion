import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { errorText } from '../../api/actions'
import { getLibraryFiles, importMakerWorld, resolveMakerWorld } from '../../api/endpoints'
import { SessionExpiredError } from '../../api/errors'
import { makerWorldImageUrl } from '../../api/media'
import {
  queryKeys,
  useLibraryFiles,
  useMakerWorldRecentImports,
  useMakerWorldStatus,
} from '../../api/queries'
import type { LibraryFile, MakerWorldModel } from '../../api/types'
import {
  findMakerWorldLink,
  importedProfiles,
  makerWorldErrorText,
  modelSummary,
  type PrintProfile,
  printProfiles,
} from '../../lib/makerworld'
import { showToast } from '../../state/toasts'
import { Thumb } from '../Thumb'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'

/**
 * "Import from MakerWorld" (PLAN §7.4): paste a model's link, pick one of its
 * print profiles, and Bambuddy downloads that 3MF into the library. The new
 * file opens ready for Slice and print….
 */
export function MakerWorldButton({
  folderId,
  folderName,
  onImported,
}: {
  /** Where the file goes; null for Bambuddy's own MakerWorld folder. */
  folderId: number | null
  folderName: string
  onImported: (file: LibraryFile) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonStyles.secondary} w-full`}
      >
        Import from MakerWorld
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Import from MakerWorld">
        <MakerWorldImporter
          folderId={folderId}
          folderName={folderName}
          onImported={(file) => {
            setOpen(false)
            onImported(file)
          }}
        />
      </Sheet>
    </>
  )
}

function MakerWorldImporter({
  folderId,
  folderName,
  onImported,
}: {
  folderId: number | null
  folderName: string
  onImported: (file: LibraryFile) => void
}) {
  const queryClient = useQueryClient()
  const status = useMakerWorldStatus(true)
  const recent = useMakerWorldRecentImports(true)
  const library = useLibraryFiles()
  const [link, setLink] = useState('')

  const find = useMutation({ mutationFn: (url: string) => resolveMakerWorld(url) })

  const save = useMutation({
    mutationFn: (vars: { model: MakerWorldModel; profile: PrintProfile }) =>
      importMakerWorld({
        model_id: vars.model.model_id,
        profile_id: vars.profile.profileId,
        instance_id: vars.profile.instanceId,
        folder_id: folderId,
        source_type: 'makerworld',
      }),
    onSuccess: async (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.libraryFolders })
      void queryClient.invalidateQueries({ queryKey: queryKeys.makerWorldRecent })
      // The import answer is thin; the list entry has everything else.
      const files = await queryClient.fetchQuery({
        queryKey: queryKeys.libraryFiles,
        queryFn: getLibraryFiles,
        staleTime: 0,
      })
      showToast(
        result.was_existing
          ? `${result.filename} was already in your library`
          : `Imported ${result.filename}`,
      )
      const entry = files.find((file) => file.id === result.library_file_id)
      if (entry) onImported(entry)
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const url = findMakerWorldLink(link)
    if (url) find.mutate(url)
  }

  const paste = async () => {
    try {
      const pasted = await navigator.clipboard.readText()
      if (pasted.trim()) {
        setLink(pasted.trim())
        find.mutate(findMakerWorldLink(pasted))
      }
    } catch {
      // No permission, or nothing to paste: the field is still there to paste into.
    }
  }

  const canPaste = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText
  const model = find.data
  const cannotDownload = status.data && !status.data.can_download

  return (
    <div className="space-y-4 pb-4">
      {cannotDownload && (
        <p role="alert" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          {status.data?.sign_in_expired
            ? 'Bambuddy’s Bambu Cloud sign-in has expired, so it can’t download from MakerWorld. Sign in again in Bambuddy’s settings.'
            : 'Bambuddy isn’t signed in to Bambu Cloud, which MakerWorld downloads need. Sign in under Settings in Bambuddy.'}
        </p>
      )}

      {/* noValidate: a link without https://, or shared text around it, is fine; Bambuddy checks it. */}
      <form onSubmit={submit} noValidate className="space-y-2">
        <label className="block space-y-1">
          <span className="text-sm text-muted">MakerWorld link</span>
          <input
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://makerworld.com/models/…"
            className="min-h-12 w-full rounded-xl border border-line bg-surface-2 px-4 text-text placeholder:text-muted"
          />
        </label>
        <p className="text-sm text-muted">
          In the MakerWorld app or site, open the model and use Share → Copy Link.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {canPaste && (
            <button
              type="button"
              onClick={() => void paste()}
              disabled={find.isPending}
              className={buttonStyles.secondary}
            >
              Paste
            </button>
          )}
          <button
            type="submit"
            disabled={find.isPending || !link.trim()}
            className={`${buttonStyles.primary} ${canPaste ? '' : 'col-span-2'}`}
          >
            {find.isPending ? 'Finding…' : 'Find'}
          </button>
        </div>
        {find.isError && !(find.error instanceof SessionExpiredError) && (
          <p role="alert" className="text-sm text-danger">
            {makerWorldErrorText(find.error, 'find') ?? errorText(find.error)}
          </p>
        )}
      </form>

      {model && (
        <ModelPicker
          key={model.model_id}
          model={model}
          imported={importedProfiles(recent.data, model.model_id)}
          library={library.data ?? []}
          destination={folderId === null ? 'Bambuddy’s MakerWorld folder' : folderName}
          canDownload={!cannotDownload}
          importing={save.isPending ? (save.variables?.profile.instanceId ?? null) : null}
          error={
            save.isError && !(save.error instanceof SessionExpiredError)
              ? (makerWorldErrorText(save.error, 'import') ?? errorText(save.error))
              : null
          }
          onImport={(profile) => save.mutate({ model, profile })}
          onOpen={onImported}
        />
      )}
    </div>
  )
}

function ModelPicker({
  model,
  imported,
  library,
  destination,
  canDownload,
  importing,
  error,
  onImport,
  onOpen,
}: {
  model: MakerWorldModel
  /** Profile id → library file id, for profiles imported before. */
  imported: Map<number, number>
  library: LibraryFile[]
  destination: string
  canDownload: boolean
  /** The instance id being downloaded, if any. */
  importing: number | null
  error: string | null
  onImport: (profile: PrintProfile) => void
  onOpen: (file: LibraryFile) => void
}) {
  const summary = modelSummary(model)
  const profiles = printProfiles(model)
  const seenBefore = (model.already_imported_library_ids ?? []).length > 0

  return (
    <section aria-label={summary.title} className="space-y-3">
      <div className="flex items-center gap-3">
        <Thumb src={makerWorldImageUrl(summary.coverUrl)} className="size-20" crop />
        <div className="min-w-0">
          <h3 className="font-semibold">{summary.title}</h3>
          {summary.creator && <p className="truncate text-sm text-muted">by {summary.creator}</p>}
          {seenBefore && (
            <p className="text-sm text-muted">You’ve imported from this model before.</p>
          )}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Print profiles</h3>
        <p className="text-sm text-muted">
          Saves to {destination}, ready to slice for your printer.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {importing !== null && (
        <p role="status" className="text-sm text-muted">
          Bambuddy is downloading it from MakerWorld. This can take up to a minute.
        </p>
      )}

      {profiles.length === 0 ? (
        <p className="text-muted">This model has no print profiles to download.</p>
      ) : (
        <ul className="divide-y divide-line">
          {profiles.map((profile) => {
            const fileId = profile.profileId !== null ? imported.get(profile.profileId) : undefined
            const file = fileId !== undefined ? library.find((f) => f.id === fileId) : undefined
            const busy = importing === profile.instanceId
            const details = [
              profile.madeFor && `For ${profile.madeFor}`,
              profile.filaments !== null &&
                (profile.filaments === 1 ? '1 filament' : `${profile.filaments} filaments`),
              profile.needsAms && 'Needs an AMS',
            ].filter(Boolean)
            return (
              <li key={profile.instanceId} className="flex items-center gap-3 py-3">
                <Thumb src={makerWorldImageUrl(profile.coverUrl)} className="size-14" crop />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{profile.title}</p>
                  {details.length > 0 && (
                    <p className="text-sm text-muted">{details.join(' · ')}</p>
                  )}
                </div>
                {file ? (
                  <button
                    type="button"
                    onClick={() => onOpen(file)}
                    className={`${buttonStyles.secondary} shrink-0`}
                  >
                    Open
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canDownload || importing !== null}
                    onClick={() => onImport(profile)}
                    aria-label={`Import ${profile.title}`}
                    className={`${buttonStyles.primary} shrink-0`}
                  >
                    {busy ? 'Importing…' : 'Import'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
