import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { parseSearchQuery } from '@/features/projects/hooks'
import { SEARCH_MAX_LENGTH, withSearchQuery } from '@/lib/search'

/** Запит із адреси сторінки результатів; на інших сторінках — null */
const searchPageQuery = ({
  pathname,
  search,
}: {
  pathname: string
  search: string
}) =>
  pathname === '/search' ? (new URLSearchParams(search).get('q') ?? '') : null

/**
 * Пошук у шапці — по всьому сайту: сторінка /search?q=… показує
 * проєкти й організації. Запит лише з хештегів («#толока») веде одразу в каталог
 * проєктів: хештеги є лише в них.
 */
export const HeaderSearch = ({ className = '' }: { className?: string }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState(() => searchPageQuery(location) ?? '')

  // На сторінці результатів поле показує її запит, і після «Назад» теж
  // (оновлення стану під час рендеру, без ефекту)
  const [seenKey, setSeenKey] = useState(location.key)
  if (location.key !== seenKey) {
    setSeenKey(location.key)
    const pageQuery = searchPageQuery(location)
    if (pageQuery !== null) setQuery(pageQuery)
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (!q) {
      void navigate('/projects')
      return
    }
    const { search, tags } = parseSearchQuery(q)
    const onlyTags = search === '' && tags.length > 0
    void navigate(withSearchQuery(onlyTags ? '/projects' : '/search', q))
  }

  return (
    <form role="search" onSubmit={handleSubmit} className={className}>
      <label className="flex h-10 w-full items-center gap-2 rounded-full border border-main-light bg-main-faint px-3.5 transition-colors focus-within:border-main focus-within:bg-white focus-within:ring-2 focus-within:ring-main/30 hover:border-main/50">
        <Search
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-strong"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={SEARCH_MAX_LENGTH}
          placeholder="Пошук на сайті"
          aria-label="Пошук на сайті"
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-black placeholder:text-muted-strong focus:outline-none"
        />
      </label>
    </form>
  )
}
