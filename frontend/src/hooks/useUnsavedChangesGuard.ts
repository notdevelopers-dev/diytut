import { useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'

/**
 * Попередження перед виходом з форми з незбереженими змінами. Перехід усередині сайту
 * (посилання, меню, «Назад») зупиняється: `blocker.state === 'blocked'`, і форма питає
 * UnsavedChangesDialog. Закрити чи оновити вкладку не дасть без питання сам браузер.
 * Зміна лише параметрів адреси (`?draft=`) — та сама сторінка, її не блокуємо.
 *
 * Перед переходом, який форма робить сама (після збереження, подачі чи видалення), —
 * `leave()`: попередження вимикається одразу, ще до наступного рендеру
 */
export const useUnsavedChangesGuard = (hasUnsavedChanges: boolean) => {
  const [isLeaving, setIsLeaving] = useState(false)
  // Те саме, що isLeaving, але видно одразу: перевірка блокування переходу викликається
  // раніше, ніж React оновить стан
  const leavingRef = useRef(false)

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leavingRef.current &&
      hasUnsavedChanges &&
      currentLocation.pathname !== nextLocation.pathname,
  )

  useEffect(() => {
    if (!hasUnsavedChanges || isLeaving) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      // Старіші браузери показують попередження лише з непорожнім returnValue
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedChanges, isLeaving])

  const leave = () => {
    leavingRef.current = true
    setIsLeaving(true)
  }

  return { blocker, isLeaving, leave }
}
