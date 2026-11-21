import { Glass } from '../glass/Glass'

export function StatusCard({ text }: { text: string }) {
  return (
    <Glass variant="card" hero as="p" className="buzz-msg" data-testid="phone-status">
      {text}
    </Glass>
  )
}
