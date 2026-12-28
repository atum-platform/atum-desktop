import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'

import { MATRIX_CHAT_TITLE_MAX } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { focusDialogField, MatrixDialogHeader } from './dialog-header'
import { runMatrixCommand } from './text-document-actions'

export function MatrixRenameChat({ current, onOpenChange, open, roomId, shared = false }: {
  current: string; onOpenChange(open: boolean): void; open: boolean; roomId: string; shared?: boolean
}) {
  const chat = useChatCopy()
  const { t } = useI18n()
  const [name, setName] = useState(current)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { if (open) { setName(current); setFailed(false) } }, [current, open])
  const empty = shared && !name.trim()
  const save = () => {
    if (pending || empty) { return }
    setPending(true); setFailed(false)
    void runMatrixCommand(shared ? { kind: 'groupName', roomId, name: name.trim() } : { kind: 'chatTitle', roomId, title: name.trim() })
      .then(() => onOpenChange(false))
      .catch(() => setFailed(true))
      .finally(() => setPending(false))
  }
  return (
    <Dialog onOpenChange={v => !pending && onOpenChange(v)} open={open}>
      <DialogContent aria-describedby={undefined} className="atum-sheet max-w-sm" data-matrix-rename onOpenAutoFocus={focusDialogField} showCloseButton={false}>
        <MatrixDialogHeader description={shared ? chat.renameGroupHelp : chat.renameHelp} title={shared ? chat.renameGroupTitle : chat.renameTitle} />
        <form id={`matrix-rename-${roomId}`} onSubmit={e => { e.preventDefault(); save() }}>
          <Input aria-label={chat.renameLabel} className="atum-input" disabled={pending} maxLength={MATRIX_CHAT_TITLE_MAX}
            onChange={e => setName(e.target.value)} onFocus={e => e.currentTarget.select()} value={name} />
        </form>
        {failed && <NoticeBand className="mt-3" role="alert" tone="failure">{chat.errorGeneric}</NoticeBand>}
        <DialogFooter>
          <Button disabled={pending} onClick={() => onOpenChange(false)} type="button" variant="ghost">{t.common.cancel}</Button>
          <Button disabled={pending || empty} form={`matrix-rename-${roomId}`} type="submit">{chat.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MatrixRoomEndConfirmDialog({
  ending,
  onClose,
  onCloseAutoFocus
}: {
  ending: { open: boolean; roomId: string; kind: 'delete' | 'leave' | 'block'; userId?: string } | null
  onClose(): void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const chat = useChatCopy()
  const [title, description, confirmLabel] = ending?.kind === 'block'
    ? [chat.blockPersonTitle, chat.blockPersonBody, chat.blockPerson]
    : ending?.kind === 'leave'
      ? [chat.leaveTitle, chat.leaveBody, chat.leave]
      : [chat.deleteChatTitle, chat.deleteChatBody, chat.delete]

  return (
    <ConfirmDialog
      cancelLabel={chat.cancel}
      confirmLabel={confirmLabel}
      description={description}
      destructive
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={async () => {
        if (!ending) { return }
        try {
          await runMatrixCommand(ending.kind === 'block' ? { kind: 'ignore', userId: ending.userId!, ignored: true } : { kind: 'forget', roomId: ending.roomId })
        } catch { throw new Error(chat.errorGeneric) }
      }}
      open={Boolean(ending?.open)}
      title={title}
    />
  )
}
