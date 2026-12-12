import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from './api'

export interface LoadState<T> {
  data: T | undefined
  error: string | null
  loading: boolean
  reload(): void
  /** Replace the loaded data locally (e.g. after a successful save). */
  setData(update: (prev: T | undefined) => T | undefined): void
}

interface Loaded<T> {
  /** The request this result belongs to. */
  key: string | null
  data: T | undefined
  error: string | null
}

/**
 * Run an async loader whenever `key` changes (or on reload()). The key must capture
 * everything the loader depends on. Keeps the last data while reloading.
 */
export function useLoad<T>(loader: () => Promise<T>, key: string): LoadState<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ key: null, data: undefined, error: null })
  const [nonce, setNonce] = useState(0)
  const requestKey = `${nonce}:${key}`

  // Always call the latest loader without re-running the effect on every render.
  const loaderRef = useRef(loader)
  useEffect(() => {
    loaderRef.current = loader
  })

  useEffect(() => {
    let cancelled = false
    loaderRef.current().then(
      (data) => {
        if (!cancelled) setLoaded({ key: requestKey, data, error: null })
      },
      (err: unknown) => {
        if (!cancelled) setLoaded((prev) => ({ key: requestKey, data: prev.data, error: errorMessage(err) }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [requestKey])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  const setData = useCallback(
    (update: (prev: T | undefined) => T | undefined) => setLoaded((prev) => ({ ...prev, data: update(prev.data) })),
    [],
  )

  const current = loaded.key === requestKey
  return {
    data: loaded.data,
    error: current ? loaded.error : null,
    loading: !current,
    reload,
    setData,
  }
}
