import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import searchIcon from '@/assets/icons/menu/search.svg'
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
 * Пошук у шапці (Figma «Frame 7») — по всьому сайту: сторінка /search?q=… показує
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
      <label className="flex h-9 w-full items-center gap-2 rounded-[5px] border border-main bg-main-light pr-3 pl-1 focus-within:ring-2 focus-within:ring-main/40">
        <img src={searchIcon} alt="" width={28} height={28} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={SEARCH_MAX_LENGTH}
          placeholder="Пошук"
          aria-label="Пошук на сайті"
          className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium text-black placeholder:text-black focus:outline-none"
        />
      </label>
    </form>
  )
}
