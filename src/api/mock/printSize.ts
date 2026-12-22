import type { PrintSize } from '../../lib/printLimits'

// Print sizes for mock mode, so the size warnings can be seen: "Hinge test" is
// too tall, "Cable clips" sits under the left plate clip, "Spool holder" is
// wider than the space between the clips. Everything else is a Benchy.

const BENCHY: PrintSize = { minX: 102, minY: 120, maxX: 141, maxY: 136, height: 48 }

const SIZES: Record<number, PrintSize> = {
  41: { minX: 110, minY: 110, maxX: 146, maxY: 146, height: 214.6 },
  22: { minX: 2.5, minY: 40, maxX: 60, maxY: 90, height: 12 },
  10: { minX: 1, minY: 20, maxX: 255, maxY: 200, height: 80 },
}

export async function mockPrintSize(fileId: number): Promise<PrintSize | null> {
  await new Promise((resolve) => setTimeout(resolve, 400))
  return SIZES[fileId] ?? BENCHY
}
