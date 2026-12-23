import { setPushClient } from '../lib/push'
import { setSocketFactory } from './socket'
import { setTransport } from './transport'

/**
 * Called once before the first render. In mock mode, swaps in fixtures.
 * `import.meta.env.VITE_MOCK` is replaced at build time, so in production this
 * branch is dead code and the mock chunk is left out of the bundle entirely.
 * (Checked inline rather than via IS_MOCK so the bundler can see it's constant.)
 */
export async function setupApi(): Promise<void> {
  if (import.meta.env.VITE_MOCK === '1') {
    const mock = await import('./mock')
    setTransport(mock.mockTransport)
    setSocketFactory(mock.createMockSocket)
    const { mockPushClient } = await import('./mock/notifications')
    setPushClient(mockPushClient)
  }
}
