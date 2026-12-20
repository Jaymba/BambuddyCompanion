import { Card } from './Card'

/** Placeholder for tabs that later phases fill in. */
export function ComingSoon({ title, children }: { title: string; children: string }) {
  return (
    <Card title={title}>
      <p className="text-muted">{children}</p>
    </Card>
  )
}
