import { useProfiles } from '../data/hooks'
import { useUserStoreRoles } from '../data/admin'
import { roleOf, useRoles } from '../data/roles'
import { formInput } from './TaskFormFields'

/**
 * Pick one member of staff for a task or for every task of a repeating template. Offers active
 * members who work at one of `storeIds` (none given = any store), narrowed to the holders of
 * `roleId` when a role is chosen. The current value always stays listed. Shared by the template
 * editor, New task and Edit task's repeat box so the three cannot drift.
 */
export default function PersonPicker({
  value,
  onChange,
  storeIds,
  roleId,
  emptyLabel,
  disabled = false,
}: {
  /** profile id; '' = nobody in particular */
  value: string
  onChange: (id: string) => void
  storeIds?: string[]
  roleId?: string | null
  emptyLabel: string
  disabled?: boolean
}) {
  const { data: profiles } = useProfiles()
  const { data: storeRoles } = useUserStoreRoles()
  const { data: roles } = useRoles()
  const scope = storeIds?.length ? new Set(storeIds) : null
  const atStores = new Set((storeRoles ?? []).filter((r) => !scope || scope.has(r.store_id)).map((r) => r.user_id))
  const people = (profiles ?? [])
    .filter(
      (p) =>
        p.id === value ||
        (!p.deactivated_at &&
          atStores.has(p.id) &&
          (roleId ? roleOf(roles, p)?.id === roleId : p.role !== 'owner' && p.role !== 'manager')),
    )
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={formInput}>
      <option value="">{emptyLabel}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.full_name}
          {p.deactivated_at ? ' (removed)' : ''}
        </option>
      ))}
    </select>
  )
}
