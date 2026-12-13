import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { errorMessage } from '../api'
import { useAuth } from '../auth-context'
import { ErrorNotice, Field, InfoNotice } from '../components/ui'

export function LoginPage() {
  const { status, signIn, notice } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (status === 'signed_in') {
    return <Navigate to={from && from !== '/login' ? from : '/'} replace />
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div className="centered-page login-page">
      <form className="card narrow login-card" onSubmit={onSubmit} aria-labelledby="login-title">
        <div className="brand brand-large">
          <img className="brand-logo" src={`${import.meta.env.BASE_URL}aria-logo.png`} alt="Aria Holding" />
          <span className="brand-name">
            Aria Time
            <small>HR portal</small>
          </span>
        </div>
        <h1 id="login-title">Sign in</h1>
        {notice && !error && <InfoNotice>{notice}</InfoNotice>}
        <ErrorNotice message={error} />
        <Field label="Email" required>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
          />
        </Field>
        <Field label="Password" required>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <button type="submit" className="btn btn-block" disabled={busy || status === 'checking'}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
