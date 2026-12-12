import { createContext, useContext } from 'react'
import type { AdminUser } from './api'

export type AuthStatus = 'checking' | 'signed_in' | 'signed_out' | 'unreachable'

export interface AuthState {
  status: AuthStatus
  user: AdminUser | null
  /** Message for the sign-in page, e.g. after a 401. */
  notice: string | null
  /** Error from the start-up session check when the server can't be reached. */
  checkError: string | null
  signIn(email: string, password: string): Promise<void>
  signOut(): void
  retryCheck(): void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
