// Reading MakerWorld models through Bambuddy's importer. `design` and each
// instance (a "print profile") are MakerWorld's own JSON, passed through by
// Bambuddy untyped; the fields read here are the ones Bambuddy's MakerWorld
// page uses (frontend/src/pages/MakerworldPage.tsx).
import { ApiError } from '../api/errors'
import type { MakerWorldModel, MakerWorldRecentImport } from '../api/types'

type Json = Record<string, unknown>

const text = (obj: Json | undefined, key: string): string => {
  const value = obj?.[key]
  return typeof value === 'string' ? value.trim() : ''
}
const count = (obj: Json | undefined, key: string): number | null => {
  const value = obj?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
const object = (obj: Json | undefined, key: string): Json | undefined => {
  const value = obj?.[key]
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined
}

/**
 * The MakerWorld link in whatever was pasted: share sheets often add words
 * around it ("Check out this model on MakerWorld: https://…").
 */
export function findMakerWorldLink(pasted: string): string {
  const match = pasted.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)*makerworld\.com\/[^\s"'<>]*/i)
  return (match?.[0] ?? pasted).trim()
}

export interface ModelSummary {
  title: string
  coverUrl: string | null
  creator: string | null
  license: string | null
}

export function modelSummary(model: MakerWorldModel): ModelSummary {
  const design = model.design as Json
  return {
    title: text(design, 'title') || 'Untitled model',
    coverUrl: text(design, 'coverUrl') || null,
    creator: text(object(design, 'designCreator'), 'name') || null,
    license: text(design, 'license') || null,
  }
}

export interface PrintProfile {
  /** The instance id, which Bambuddy's import takes along with the profile id. */
  instanceId: number
  profileId: number | null
  title: string
  coverUrl: string | null
  /** The printer it was sliced for on MakerWorld, e.g. "P1S". */
  madeFor: string | null
  filaments: number | null
  needsAms: boolean
}

/** The model's print profiles, in MakerWorld's order. Ones without an id can't be imported. */
export function printProfiles(model: MakerWorldModel): PrintProfile[] {
  return (model.instances as Json[]).flatMap((instance, index) => {
    const instanceId = count(instance, 'id')
    if (instanceId === null) return []
    return [
      {
        instanceId,
        profileId: count(instance, 'profileId'),
        title: text(instance, 'title') || `Print profile ${index + 1}`,
        coverUrl: text(instance, 'cover') || null,
        madeFor: text(object(instance, 'compatibility'), 'devProductName') || null,
        filaments: count(instance, 'materialCnt'),
        needsAms: instance.needAms === true,
      },
    ]
  })
}

/**
 * Profiles of this model already imported, profile id → library file id.
 * Bambuddy records each import's source as
 * `https://makerworld.com/models/{model}#profileId-{profile}`.
 */
export function importedProfiles(
  recent: MakerWorldRecentImport[] | undefined,
  modelId: number,
): Map<number, number> {
  const imported = new Map<number, number>()
  for (const row of recent ?? []) {
    const match = row.source_url?.match(/\/models\/(\d+)#profileId-(\d+)/)
    if (match && Number(match[1]) === modelId) imported.set(Number(match[2]), row.library_file_id)
  }
  return imported
}

/** What to say when looking up or importing a model fails. */
export function makerWorldErrorText(err: unknown, step: 'find' | 'import'): string | null {
  if (!(err instanceof ApiError)) return null
  switch (err.status) {
    case 400:
      return step === 'find'
        ? 'That isn’t a MakerWorld model link. On MakerWorld, open the model, then Share → Copy Link.'
        : err.message
    case 401:
    case 403:
      return 'Bambu Cloud refused Bambuddy’s sign-in. Sign in to Bambu Cloud again in Bambuddy’s settings.'
    case 404:
      return 'MakerWorld doesn’t have that model. It may have been removed or made private.'
    case 502:
    case 503:
      return 'MakerWorld didn’t answer. Try again in a moment.'
    case 524:
      return 'Cloudflare stopped waiting after 100 seconds. Bambuddy may still finish the download: check the MakerWorld folder in a minute.'
    default:
      return null
  }
}
