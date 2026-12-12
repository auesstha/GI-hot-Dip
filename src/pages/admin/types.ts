import type { Profile } from '../../contexts/AuthContext'

export interface Permission {
  id: string
  user_id: string
  module: string
  can_view: boolean
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_backdate: boolean
  can_export: boolean
  updated_by: string | null
  updated_at: string
}

export interface ProfileWithPerms extends Profile {
  permissions?: Permission[]
}

export const MODULES = [
  { key: 'cashbook',        label: 'ক্যাশবুক' },
  { key: 'production',      label: 'উৎপাদন' },
  { key: 'stock',           label: 'স্টক' },
  { key: 'suppliers',       label: 'সরবরাহকারী' },
  { key: 'customers',       label: 'ক্রেতা' },
  { key: 'workers_payroll', label: 'শ্রমিক/বেতন' },
  { key: 'outside_labour',  label: 'বাইরের শ্রমিক' },
  { key: 'trips',           label: 'ট্রিপ' },
  { key: 'bhatti',          label: 'ভাট্টি' },
  { key: 'loans',           label: 'ঋণ' },
  { key: 'assets',          label: 'সম্পদ' },
  { key: 'reports',         label: 'রিপোর্ট' },
  { key: 'master_data',     label: 'মাস্টার ডেটা' },
] as const

export const ACTIONS = [
  { key: 'can_view',      label: 'View' },
  { key: 'can_create',    label: 'Create' },
  { key: 'can_edit',      label: 'Edit' },
  { key: 'can_delete',    label: 'Delete' },
  { key: 'can_backdate',  label: 'Backdate' },
  { key: 'can_export',    label: 'Export' },
] as const

export type PermissionsMap = Record<string, Record<string, boolean>>

export function emptyPermissions(): PermissionsMap {
  const map: PermissionsMap = {}
  for (const m of MODULES) {
    map[m.key] = {
      can_view: false, can_create: false, can_edit: false,
      can_delete: false, can_backdate: false, can_export: false,
    }
  }
  return map
}

export function permissionsFromArray(perms: Permission[]): PermissionsMap {
  const map = emptyPermissions()
  for (const p of perms) {
    if (map[p.module]) {
      map[p.module] = {
        can_view: p.can_view, can_create: p.can_create, can_edit: p.can_edit,
        can_delete: p.can_delete, can_backdate: p.can_backdate, can_export: p.can_export,
      }
    }
  }
  return map
}
