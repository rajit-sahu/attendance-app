import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ApiError,
  clearToken,
  errorMessage,
  getMe,
  getToken,
  login,
  setToken,
  setUnauthorizedHandler,
  type AdminUser,
} from './api'
import { AuthContext, type AuthState, type AuthStatus } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => (getToken() ? 'checking' : 'signed_out'))
  const [user, setUser] = useState<AdminUser | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checkNonce, setCheckNonce] = useState(0)

  // Any 401 from an authenticated call: token already cleared by api.ts; go back to sign-in.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      setStatus('signed_out')
      setNotice('Your session has ended. Please sign in again.')
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  // On start-up, check a saved token is still valid.
  useEffect(() => {
    if (!getToken()) return
    let cancelled = false
    getMe().then(
      (me) => {
        if (cancelled) return
        setUser(me)
        setStatus('signed_in')
        setCheckError(null)
      },
      (err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearToken()
          setStatus('signed_out')
          if (err.status === 403) setNotice('That account cannot use the HR portal.')
        } else {
          setCheckError(errorMessage(err))
          setStatus('unreachable')
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [checkNonce])

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await login(email, password)
    setToken(res.token)
    setUser(res.user)
    setNotice(null)
    setCheckError(null)
    setStatus('signed_in')
  }, [])

  const signOut = useCallback(() => {
    clearToken()
    setUser(null)
    setNotice(null)
    setStatus('signed_out')
  }, [])

  const retryCheck = useCallback(() => {
    setStatus('checking')
    setCheckNonce((n) => n + 1)
  }, [])

  const value = useMemo<AuthState>(
    () => ({ status, user, notice, checkError, signIn, signOut, retryCheck }),
    [status, user, notice, checkError, signIn, signOut, retryCheck],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
