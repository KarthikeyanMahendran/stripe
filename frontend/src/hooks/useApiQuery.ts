import { useCallback, useEffect, useState } from 'react'
import { describeApiError } from '../api/client'

export interface ApiQueryState<T> {
  data: T | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}

export function useApiQuery<T>(fetcher: () => Promise<T>): ApiQueryState<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const result = await fetcher()
      setError(null)
      setData(result)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [fetcher])

  useEffect(() => {
    let active = true
    fetcher()
      .then((result) => {
        if (!active) return
        setError(null)
        setData(result)
      })
      .catch((err) => {
        if (!active) return
        setError(describeApiError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetcher])

  return { data, loading, error, refresh }
}
