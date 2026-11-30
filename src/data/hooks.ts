import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, ORG_ID } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import type {
  AppNotification,
  AppRole,
  ChecklistItem,
  Delivery,
  Escalation,
  Profile,
  EvidenceReqs,
  StoreUnit,
  TaskCategory,
  TaskInstance,
  TaskPriority,
} from '../lib/types'
import type { ChecklistDef } from './admin'

// ---------- realtime: invalidate on any change ----------
export function useRealtimeSync() {
  const qc = useQueryClient()
  useEffect(() => {
    // debounce (400ms trailing) so bursts of changes don't cause a refetch storm
    let timer: ReturnType<typeof setTimeout> | undefined
    const ch = supabase
      .channel('ops-live')
      .on('postgres_changes', { event: '*', schema: 'public' }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => qc.invalidateQueries(), 400)
      })
      .subscribe()
    return () => {
      clearTimeout(timer)
      supabase.removeChannel(ch)
    }
  }, [qc])
}

// ---------- queries ----------
export function useProfiles() {
  return useQuery({
    queryKey: ['profiles'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*')
      if (error) throw error
      return data as Profile[]
    },
  })
}

// PostgREST returns at most this many rows per request (Supabase "Max rows" setting), so
// anything that can outgrow it must page; a single request would silently drop the rest
const PAGE = 1000

export function useTasks(filter?: { storeId?: string | 'all' }) {
  const storeId = filter?.storeId
  return useQuery({
    queryKey: ['tasks', storeId ?? 'all'],
    queryFn: async () => {
      const out: TaskInstance[] = []
      for (let from = 0; ; from += PAGE) {
        let q = supabase
          .from('task_instances')
          .select('*')
          .order('due_at', { ascending: true, nullsFirst: false })
          // unique tie-breaker so pages never overlap or skip rows
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (storeId && storeId !== 'all') q = q.eq('store_id', storeId)
        const { data, error } = await q
        if (error) throw error
        out.push(...(data as TaskInstance[]))
        if (!data || data.length < PAGE) break
      }
      return out
    },
  })
}

/** One task by id (null = not found / not visible), for screens that work on a single task. */
export function useTask(id: string | null | undefined) {
  return useQuery({
    queryKey: ['task', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('task_instances').select('*').eq('id', id!).maybeSingle()
      if (error) throw error
      return (data as TaskInstance | null) ?? null
    },
  })
}

/**
 * Is this open task on a member's own list? A task with a named assignee belongs to that person.
 * Otherwise it must be at one of their stores and, when the task is for a role, they must hold
 * that role. A task for "anyone at the store" goes to the shop floor (staff and team leaders),
 * not to back-office members.
 */
export function isMyTask(
  t: TaskInstance,
  me: { uid: string; storeIds: string[]; roleId: string | null; base: AppRole },
): boolean {
  if (t.assigned_to) return t.assigned_to === me.uid
  if (!me.storeIds.includes(t.store_id)) return false
  if (t.assigned_role_id) return t.assigned_role_id === me.roleId
  return me.base === 'staff' || me.base === 'team_leader'
}

export const OPEN_TASK_STATUSES = ['scheduled', 'assigned', 'in_progress', 'rejected']

export function useMyTasks() {
  const { session, myStoreIds, role, profile } = useAuth()
  return useQuery({
    queryKey: ['my-tasks', session?.user.id, myStoreIds.join(','), role?.id ?? null, profile?.role],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_instances')
        .select('*')
        .in('status', OPEN_TASK_STATUSES)
        .order('due_at', { ascending: true, nullsFirst: false })
      if (error) throw error
      // assigned to me, or unassigned in one of my stores and meant for my role (or for anyone)
      const me = {
        uid: session!.user.id,
        storeIds: myStoreIds,
        roleId: role?.id ?? null,
        base: profile?.role ?? 'staff',
      }
      return (data as TaskInstance[]).filter((t) => isMyTask(t, me))
    },
  })
}

export function useChecklistItems(instanceId: string | null) {
  return useQuery({
    queryKey: ['items', instanceId],
    enabled: !!instanceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('checklist_items')
        .select('*')
        .eq('instance_id', instanceId!)
        .order('position')
      if (error) throw error
      return data as ChecklistItem[]
    },
  })
}

export function useStoreUnits(storeId?: string) {
  return useQuery({
    queryKey: ['units', storeId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('store_units').select('*').order('display_order')
      if (storeId) q = q.eq('store_id', storeId)
      const { data, error } = await q
      if (error) throw error
      return data as StoreUnit[]
    },
  })
}

export function useDeliveries(storeId?: string | 'all') {
  return useQuery({
    queryKey: ['deliveries', storeId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('deliveries').select('*').order('submitted_at', { ascending: false })
      if (storeId && storeId !== 'all') q = q.eq('store_id', storeId)
      const { data, error } = await q
      if (error) throw error
      return data as Delivery[]
    },
  })
}

export function useInvoices(storeId?: string | 'all') {
  return useQuery({
    queryKey: ['invoices', storeId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('invoices').select('*').order('uploaded_at', { ascending: false })
      if (storeId && storeId !== 'all') q = q.eq('store_id', storeId)
      const { data, error } = await q
      if (error) throw error
      return data as import('../lib/types').Invoice[]
    },
  })
}

export function useEscalations(storeId?: string | 'all') {
  return useQuery({
    queryKey: ['escalations', storeId ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('escalations')
        .select('*')
        .neq('status', 'resolved')
        .order('created_at', { ascending: false })
      if (storeId && storeId !== 'all') q = q.eq('store_id', storeId)
      const { data, error } = await q
      if (error) throw error
      return data as Escalation[]
    },
  })
}

export function useNotifications() {
  const { session } = useAuth()
  return useQuery({
    queryKey: ['notifications', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return data as AppNotification[]
    },
  })
}

// ---------- helpers (shared with the offline flusher) ----------
import {
  audit,
  enqueueOp,
  notify,
  pendingOpsCount,
  reviewerProfiles,
  reviewers,
  roleLink,
  submitDeliveryCore,
  submitIncidentCore,
  submitTempLogCore,
  type DeliveryArgs,
  type IncidentArgs,
  type TempLogArgs,
} from './ops'

/** Count of queued offline submissions (polls Dexie). */
export function usePendingOps(): number {
  const { data } = useQuery({
    queryKey: ['pending-ops'],
    queryFn: pendingOpsCount,
    refetchInterval: 4000,
  })
  return data ?? 0
}

/**
 * A request that dies mid-flight (offline, DNS, aborted) throws a TypeError /
 * "Failed to fetch" with no PostgREST `code` — those are safe to queue and retry.
 * Errors carrying a `code` came back from the API and must surface to the UI.
 */
function isNetworkError(e: unknown): boolean {
  if (e instanceof TypeError) return true
  if (typeof e === 'object' && e !== null && 'code' in e) return false
  return true
}

// ---------- mutations ----------
export function useReviewTask() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: {
      instance: TaskInstance
      verdict: 'approved' | 'rejected' | 'reopened'
      feedback?: string
      /** reopen only: who redoes it — a user id, null = anyone at the store; undefined = unchanged */
      assignTo?: string | null
    }) => {
      const uid = session!.user.id
      const { instance, verdict, feedback } = args
      const reassign = verdict === 'reopened' && args.assignTo !== undefined
      const status =
        verdict === 'approved' ? 'completed' : verdict === 'rejected' ? 'rejected' : 'assigned'
      const patch: Partial<TaskInstance> & Record<string, unknown> = {
        status,
        reviewed_at: new Date().toISOString(),
        reviewed_by: uid,
        review_feedback: feedback ?? null,
      }
      if (verdict === 'approved') patch.completed_at = new Date().toISOString()
      if (reassign) patch.assigned_to = args.assignTo ?? null
      const { error } = await supabase.from('task_instances').update(patch).eq('id', instance.id)
      if (error) throw error
      await supabase.from('approvals').insert({
        org_id: ORG_ID,
        instance_id: instance.id,
        reviewer: uid,
        verdict,
        feedback: feedback ?? null,
      })
      // a reopen picked for someone else goes to them; otherwise whoever handed it in hears back
      const recipient = reassign && args.assignTo ? args.assignTo : instance.submitted_by
      if (recipient) {
        await notify([recipient], {
          org_id: ORG_ID,
          type: verdict,
          title:
            verdict === 'approved'
              ? `“${instance.title}” approved`
              : verdict === 'rejected'
                ? `“${instance.title}” rejected`
                : recipient !== instance.submitted_by
                  ? `“${instance.title}” reopened — assigned to you`
                  : `“${instance.title}” reopened`,
          body: feedback ?? null,
          deep_link: '/staff/tasks',
          icon: verdict === 'approved' ? 'seal-check' : 'arrow-counter-clockwise',
        } as never)
      }
      await audit(uid, `task.${verdict}`, 'task_instance', instance.id, {
        feedback,
        ...(reassign ? { assigned_to: args.assignTo ?? null, previous_assignee: instance.assigned_to } : {}),
      })
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useReviewDelivery() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: { delivery: Delivery; verdict: 'approved' | 'rejected' }) => {
      const uid = session!.user.id
      const patch =
        args.verdict === 'approved'
          ? { status: 'approved', approved_by: uid, approved_at: new Date().toISOString() }
          : { status: 'rejected', reviewed_by: uid, reviewed_at: new Date().toISOString() }
      const { error } = await supabase.from('deliveries').update(patch).eq('id', args.delivery.id)
      if (error) throw error
      await audit(uid, `delivery.${args.verdict}`, 'delivery', args.delivery.id)
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

/** Remote-Office review step (FR-6.4 step 2): cost verification -> Owner approval. */
export function useVerifyDelivery() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: {
      delivery: Delivery
      cost: number | null
      eposUpdated: boolean
      stockShortages: string
    }) => {
      const uid = session!.user.id
      const { error } = await supabase
        .from('deliveries')
        .update({
          cost: args.cost,
          epos_updated: args.eposUpdated,
          stock_shortages: args.stockShortages || null,
          status: 'verified',
          reviewed_by: uid,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', args.delivery.id)
      if (error) throw error
      const mgmt = await reviewers(['owner'])
      await notify(mgmt, {
        org_id: ORG_ID,
        type: 'delivery',
        title: `Delivery verified — ${args.delivery.supplier}`,
        body: 'Cost confirmed by Remote Office. Awaiting your approval.',
        deep_link: '/owner/deliveries',
        icon: 'truck',
      } as never)
      await audit(uid, 'delivery.verified', 'delivery', args.delivery.id, {
        cost: args.cost,
        epos_updated: args.eposUpdated,
      })
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useSubmitChecklist() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: {
      instance: TaskInstance
      geofenceVerdict: string
      gps?: { lat?: number; lng?: number; accuracy?: number }
    }) => {
      const uid = session!.user.id
      const ts = new Date().toISOString()
      // templates can opt out of review: the submit completes the task straight away
      const autoComplete = args.instance.requires_approval === false
      const { error } = await supabase
        .from('task_instances')
        .update({
          status: autoComplete ? 'completed' : 'submitted',
          submitted_at: ts,
          submitted_by: uid,
          ...(autoComplete ? { completed_at: ts } : {}),
          geofence_verdict: args.geofenceVerdict,
          gps_lat: args.gps?.lat ?? null,
          gps_lng: args.gps?.lng ?? null,
          gps_accuracy: args.gps?.accuracy ?? null,
        })
        .eq('id', args.instance.id)
      if (error) throw error
      if (autoComplete) {
        await audit(uid, 'task.completed', 'task_instance', args.instance.id, {
          geofence: args.geofenceVerdict,
          auto_approved: true,
        })
        return
      }
      const recips = await reviewerProfiles(['owner', 'manager', 'team_leader'])
      await notify(
        recips.map((p) => ({
          id: p.id,
          deep_link: roleLink(p.role, { mgmt: '/owner/approvals', team_leader: '/leader' }),
        })),
        {
          org_id: ORG_ID,
          type: 'submitted',
          title: `“${args.instance.title}” submitted, awaiting review`,
          body: null,
          deep_link: '/owner/approvals',
          icon: 'seal-check',
        } as never,
      )
      await audit(uid, 'task.submitted', 'task_instance', args.instance.id, {
        geofence: args.geofenceVerdict,
      })
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useSubmitTempLog() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: TempLogArgs) => {
      const uid = session!.user.id
      const queue = async () => {
        await enqueueOp(uid, 'temp_log', args)
        return { breaches: args.readings.filter((r) => r.value > r.unit.breach_above).length, queued: true }
      }
      if (!navigator.onLine) return queue()
      try {
        return await submitTempLogCore(uid, args)
      } catch (e) {
        if (isNetworkError(e)) return queue()
        throw e
      }
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useSubmitDelivery() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: DeliveryArgs) => {
      const uid = session!.user.id
      const queue = async () => {
        await enqueueOp(uid, 'delivery', args)
        return { queued: true }
      }
      if (!navigator.onLine) return queue()
      try {
        return await submitDeliveryCore(uid, args)
      } catch (e) {
        if (isNetworkError(e)) return queue()
        throw e
      }
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useSubmitIncident() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: IncidentArgs) => {
      const uid = session!.user.id
      const queue = async () => {
        await enqueueOp(uid, 'incident', args)
        return { queued: true }
      }
      if (!navigator.onLine) return queue()
      try {
        return await submitIncidentCore(uid, args)
      } catch (e) {
        if (isNetworkError(e)) return queue()
        throw e
      }
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export interface CreateTaskArgs {
  title: string
  storeIds: string[]
  assignedTo: string | null
  /** role the task is for when nobody is named; null/omitted = anyone at the store */
  assignedRoleId?: string | null
  dueAt: string | null
  priority: TaskPriority
  category: TaskCategory
  evidence: EvidenceReqs
  /** when set, the instance is linked to the template and the DB trigger expands its checklist */
  templateId?: string | null
  description?: string | null
  geofencePolicy?: 'none' | 'flag' | 'block'
  isTemperatureLog?: boolean
  /** omit to inherit from the template (DB trigger); custom tasks default to true */
  requiresApproval?: boolean
  /** when the task is marked missed and escalated if still open; null = never */
  cutoffAt?: string | null
  /** per-task checklist definition; omit/null = expand the template's checklist (DB trigger) */
  checklist?: ChecklistDef[] | null
}

export function useCreateTask() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: CreateTaskArgs) => {
      const uid = session!.user.id
      const { data, error } = await supabase
        .from('task_instances')
        .insert(
          args.storeIds.map((sid) => ({
            org_id: ORG_ID,
            store_id: sid,
            template_id: args.templateId ?? null,
            title: args.title,
            description: args.description ?? null,
            category: args.category,
            priority: args.priority,
            status: 'assigned',
            evidence: args.evidence,
            geofence_policy: args.geofencePolicy ?? 'none',
            is_temperature_log: args.isTemperatureLog ?? false,
            requires_approval: args.requiresApproval ?? null,
            checklist: args.checklist ?? null,
            due_at: args.dueAt,
            cutoff_at: args.cutoffAt ?? null,
            assigned_to: args.assignedTo,
            assigned_role_id: args.assignedRoleId ?? null,
          })),
        )
        .select('id')
      if (error) throw error
      if (args.assignedTo) {
        await notify([args.assignedTo], {
          org_id: ORG_ID,
          type: 'assigned',
          title: `New task: ${args.title}`,
          body: null,
          deep_link: '/staff/tasks',
          icon: 'clipboard-text',
        } as never)
      }
      await audit(uid, 'task.created', 'task_instance', (data as { id: string }[])[0]?.id ?? '', {
        stores: args.storeIds.length,
        template_id: args.templateId ?? null,
      })
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useResolveEscalation() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: { id: string; status: 'investigating' | 'resolved' }) => {
      const patch: Record<string, unknown> = { status: args.status }
      if (args.status === 'resolved') {
        patch.resolved_at = new Date().toISOString()
        patch.resolved_by = session!.user.id
      }
      const { data, error } = await supabase
        .from('escalations')
        .update(patch)
        .eq('id', args.id)
        .select('id')
      if (error) throw error
      // RLS filters a disallowed update to zero rows without an error — don't report success
      if (!data?.length) throw new Error('You don’t have permission to update this escalation')
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('user_id', session!.user.id)
        .is('read_at', null)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

export function useToggleChecklistItem() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: async (args: { item: ChecklistItem; patch: Partial<ChecklistItem> }) => {
      const { error } = await supabase
        .from('checklist_items')
        .update({
          ...args.patch,
          checked_by: session!.user.id,
          checked_at: new Date().toISOString(),
        })
        .eq('id', args.item.id)
      if (error) throw error
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ['items', v.item.instance_id] }),
  })
}
