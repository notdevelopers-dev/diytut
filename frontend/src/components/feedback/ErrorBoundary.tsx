import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

/** Ловить помилки рендеру, щоб замість білого екрана показати повідомлення. */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Помилка рендеру:', error, info.componentStack)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-main-faint p-6 text-center">
        <p className="text-lg font-bold text-black">Щось пішло не так</p>
        <p className="max-w-sm text-sm text-muted-strong">
          Сторінка зламалася через помилку в застосунку. Оновіть її: дані, які
          ви вже зберегли, нікуди не зникли.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-1 h-10 cursor-pointer rounded-full bg-main px-5 text-sm font-medium text-black transition-colors hover:bg-main-hover"
        >
          Оновити сторінку
        </button>
      </div>
    )
  }
}
