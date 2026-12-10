import type { ReactNode } from 'react'
import type { Blocker } from 'react-router-dom'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Питання перед виходом з форми з незбереженими змінами (useUnsavedChangesGuard).
 * «Піти» продовжує перехід, «Залишитися» чи Escape — скасовує
 */
export const UnsavedChangesDialog = ({
  blocker,
  children = 'Незбережені зміни буде втрачено.',
}: {
  blocker: Blocker
  /** Що буде втрачено й як цього уникнути */
  children?: ReactNode
}) =>
  blocker.state === 'blocked' ? (
    <ConfirmDialog
      title="Піти без збереження?"
      confirmLabel="Піти"
      cancelLabel="Залишитися"
      onConfirm={() => blocker.proceed()}
      onCancel={() => blocker.reset()}
    >
      {children}
    </ConfirmDialog>
  ) : null
