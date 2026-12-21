import { useSyncExternalStore } from 'react'

export type ToastTone = 'ok' | 'danger'

export interface Toast {
  id: number
  message: string
  tone: ToastTone
}

const SHOW_MS = 4_000

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((toast) => toast.id !== id)
  emit()
}

/** A short notice above the tab bar: what an action did, or why it failed. */
export function showToast(message: string, tone: ToastTone = 'ok'): void {
  const id = nextId++
  toasts = [...toasts.slice(-2), { id, message, tone }]
  emit()
  window.setTimeout(() => dismissToast(id), tone === 'danger' ? SHOW_MS * 2 : SHOW_MS)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribe, () => toasts)
}
