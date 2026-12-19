import GrantEditor from './GrantEditor'
import type { ProfileWithPerms } from './types'

interface Props {
  user: ProfileWithPerms
  mode: 'approve' | 'edit'
  currentAdminId: string
  onClose: () => void
  onSuccess: (msg: string) => void
  onError: (msg: string) => void
}

/**
 * Thin wrapper — directly opens the unified Granular Permission Manager.
 * No intermediate step, no separate "edit granular permissions" button.
 */
export default function ApproveModal(props: Props) {
  return <GrantEditor {...props} />
}
