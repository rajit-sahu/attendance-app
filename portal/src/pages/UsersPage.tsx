import { useState, type FormEvent } from 'react'
import { createUser, errorMessage, listUsers, updateUser, type AdminRole, type AdminUserRow } from '../api'
import { useAuth } from '../auth-context'
import { Badge, EmptyRow, ErrorNotice, Field, Loading, PageHeader, SuccessNotice } from '../components/ui'
import { roleLabel } from '../format'
import { useLoad } from '../useLoad'

/** Roles the API accepts in this version. */
const ROLES: AdminRole[] = ['hr_admin']
const MIN_PASSWORD = 10
const MIN_ACTIVE_HR_ADMINS = 2

export function UsersPage() {
  const { user: me } = useAuth()
  const users = useLoad(listUsers, '')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [resetFor, setResetFor] = useState<string | null>(null)

  const rows = users.data ?? []
  const activeHrAdmins = rows.filter((u) => u.isActive && u.role === 'hr_admin').length

  function replace(saved: AdminUserRow) {
    users.setData((list) => list?.map((u) => (u.id === saved.id ? saved : u)))
  }

  async function toggleActive(u: AdminUserRow) {
    setMessage(null)
    setError(null)
    if (u.isActive && u.role === 'hr_admin' && activeHrAdmins <= MIN_ACTIVE_HR_ADMINS) {
      setError(`At least ${MIN_ACTIVE_HR_ADMINS} active HR admins must remain, so the portal is never locked out. Add another first.`)
      return
    }
    const verb = u.isActive ? 'Deactivate' : 'Reactivate'
    if (!window.confirm(`${verb} ${u.name} (${u.email})?`)) return
    setBusyId(u.id)
    try {
      const saved = await updateUser(u.id, { isActive: !u.isActive })
      replace(saved)
      setMessage(`${saved.name} is now ${saved.isActive ? 'active' : 'deactivated'}.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <PageHeader title="Admin users">
        People who can sign in to this portal. At least {MIN_ACTIVE_HR_ADMINS} HR admins must stay active at all times.
      </PageHeader>

      <SuccessNotice message={message} />
      <ErrorNotice message={error} />

      <section className="card">
        <h2>Users</h2>
        <ErrorNotice message={users.error} />
        {users.loading && !users.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Admin users</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <EmptyRow colSpan={5}>No users.</EmptyRow>}
                {rows.map((u) => (
                  <UserRow
                    key={u.id}
                    user={u}
                    isMe={me?.id === u.id}
                    busy={busyId === u.id}
                    resetOpen={resetFor === u.id}
                    onToggleActive={() => toggleActive(u)}
                    onOpenReset={() => {
                      setResetFor(resetFor === u.id ? null : u.id)
                      setMessage(null)
                      setError(null)
                    }}
                    onPasswordReset={(saved) => {
                      replace(saved)
                      setResetFor(null)
                      setMessage(`Password changed for ${saved.name}. Give them the new password privately.`)
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <NewUserForm
        onCreated={(u) => {
          users.setData((list) => [...(list ?? []), u])
          setError(null)
          setMessage(`Added ${u.name} (${u.email}).`)
        }}
      />
    </>
  )
}

function UserRow({
  user,
  isMe,
  busy,
  resetOpen,
  onToggleActive,
  onOpenReset,
  onPasswordReset,
}: {
  user: AdminUserRow
  isMe: boolean
  busy: boolean
  resetOpen: boolean
  onToggleActive: () => void
  onOpenReset: () => void
  onPasswordReset: (u: AdminUserRow) => void
}) {
  return (
    <>
      <tr className={user.isActive ? undefined : 'row-inactive'}>
        <td>
          {user.name}
          {isMe && <span className="muted small"> (you)</span>}
        </td>
        <td>{user.email}</td>
        <td>{roleLabel(user.role)}</td>
        <td>{user.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="grey">Deactivated</Badge>}</td>
        <td className="actions">
          <button type="button" className="btn btn-small btn-secondary" onClick={onOpenReset} aria-expanded={resetOpen}>
            Reset password
          </button>
          <button
            type="button"
            className="btn btn-small btn-secondary"
            onClick={onToggleActive}
            disabled={busy || isMe}
            title={isMe ? "You can't deactivate your own account" : undefined}
          >
            {user.isActive ? 'Deactivate' : 'Reactivate'}
          </button>
        </td>
      </tr>
      {resetOpen && (
        <tr className="row-expanded">
          <td colSpan={5}>
            <PasswordResetForm user={user} onDone={onPasswordReset} onCancel={onOpenReset} />
          </td>
        </tr>
      )}
    </>
  )
}

function PasswordResetForm({
  user,
  onDone,
  onCancel,
}: {
  user: AdminUserRow
  onDone: (u: AdminUserRow) => void
  onCancel: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (password.length < MIN_PASSWORD) return setError(`The password must be at least ${MIN_PASSWORD} characters.`)
    if (password !== confirm) return setError('The two passwords do not match.')
    setError(null)
    setSaving(true)
    try {
      onDone(await updateUser(user.id, { password }))
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={`Reset password for ${user.name}`}>
      <div className="inline-form">
        <Field label={`New password for ${user.name}`} hint={`At least ${MIN_PASSWORD} characters`}>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Repeat new password">
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Saving…' : 'Set password'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <ErrorNotice message={error} />
    </form>
  )
}

function NewUserForm({ onCreated }: { onCreated: (u: AdminUserRow) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<AdminRole>('hr_admin')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    if (password.length < MIN_PASSWORD) return setError(`The password must be at least ${MIN_PASSWORD} characters.`)
    setError(null)
    setSaving(true)
    try {
      const created = await createUser({ name: name.trim(), email: email.trim(), password, role })
      onCreated(created)
      setName('')
      setEmail('')
      setPassword('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} noValidate aria-labelledby="new-user">
      <h2 id="new-user">Add a user</h2>
      <div className="form-grid">
        <Field label="Name" required>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Email" required>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Initial password" required hint={`At least ${MIN_PASSWORD} characters`}>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label="Role" hint="Only HR admin exists in this version; it has full access.">
          <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ErrorNotice message={error} />
      <div className="button-row">
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Adding…' : 'Add user'}
        </button>
      </div>
    </form>
  )
}
