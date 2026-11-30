import { UsersThree } from '@phosphor-icons/react'
import { assignableRoles, useRoles } from '../data/roles'

/**
 * Who a template's (or a task's) work is for: anyone at the store, or the members holding one
 * role. Only roles that can carry out tasks are offered. Shared by the template editor and the
 * create-task form so the two cannot drift.
 */
export default function RolePicker({
  value,
  onChange,
  disabled = false,
}: {
  /** role id; null = anyone at the store */
  value: string | null
  onChange: (roleId: string | null) => void
  disabled?: boolean
}) {
  const { data: roles } = useRoles()
  const options = assignableRoles(roles)
  // a role that was removed, or re-based so it can no longer do tasks, still shows while selected
  const orphan = value && !options.some((r) => r.id === value) ? (roles ?? []).find((r) => r.id === value) : null
  const chip = (active: boolean) =>
    `rounded-[10px] border px-3 py-2 text-xs font-semibold disabled:opacity-60 ${
      active ? 'border-brand bg-brand-tint text-brand-dark' : 'border-ink/15 bg-white text-slate'
    }`
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" disabled={disabled} onClick={() => onChange(null)} className={`${chip(!value)} flex items-center gap-1.5`}>
        <UsersThree size={14} /> Anyone at the store
      </button>
      {options.map((r) => (
        <button key={r.id} type="button" disabled={disabled} onClick={() => onChange(r.id)} className={chip(value === r.id)}>
          {r.name}
        </button>
      ))}
      {orphan && (
        <button type="button" disabled className={chip(true)}>
          {orphan.name}
        </button>
      )}
    </div>
  )
}
