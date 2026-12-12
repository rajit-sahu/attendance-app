// Small presentational building blocks shared by the pages.
import type { ReactNode } from 'react'

/** A labelled form control. The control is nested in the <label>, so it is labelled for screen readers. */
export function Field({
  label,
  hint,
  required,
  wide,
  children,
}: {
  label: string
  hint?: ReactNode
  required?: boolean
  wide?: boolean
  children: ReactNode
}) {
  return (
    <label className={wide ? 'field field-wide' : 'field'}>
      <span className="field-label">
        {label}
        {required && (
          <span className="required" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function ErrorNotice({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <div className="notice notice-error" role="alert">
      {message}
    </div>
  )
}

export function SuccessNotice({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <div className="notice notice-success" role="status">
      {message}
    </div>
  )
}

export function InfoNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice-info">{children}</div>
}

export type BadgeTone = 'green' | 'red' | 'amber' | 'blue' | 'grey' | 'purple'

export function Badge({ tone, children, title }: { tone: BadgeTone; children: ReactNode; title?: string }) {
  return (
    <span className={`badge badge-${tone}`} title={title}>
      {children}
    </span>
  )
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return (
    <p className="muted" role="status">
      {what}…
    </p>
  )
}

export function PageHeader({ title, actions, children }: { title: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {children && <div className="page-intro">{children}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="empty">
        {children}
      </td>
    </tr>
  )
}
