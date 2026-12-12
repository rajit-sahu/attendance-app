import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth-context'
import { ErrorNotice, Loading } from './ui'

/** Shows children only when signed in; otherwise sends the user to the sign-in page. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, checkError, retryCheck, signOut } = useAuth()
  const location = useLocation()

  if (status === 'checking') {
    return (
      <div className="centered-page">
        <Loading what="Checking your session" />
      </div>
    )
  }
  if (status === 'unreachable') {
    return (
      <div className="centered-page">
        <div className="card narrow">
          <h1>Can't reach the server</h1>
          <ErrorNotice message={checkError} />
          <div className="button-row">
            <button type="button" className="btn" onClick={retryCheck}>
              Try again
            </button>
            <button type="button" className="btn btn-secondary" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    )
  }
  if (status === 'signed_out') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  return <>{children}</>
}
