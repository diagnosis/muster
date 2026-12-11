import { createContext, useContext } from 'react'

type Handler = (data: string) => void

export const Ctx = createContext<{
  subscribe: (type: string, h: Handler) => () => void
} | null>(null)

export function useEvents() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useEvents outside EventsProvider')
  return v
}
