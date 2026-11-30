import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isToday } from 'date-fns'
import {
  ChartBar,
  CheckCircle,
  ClockCountdown,
  ListBullets,
  MagnifyingGlass,
  SealCheck,
  ShieldCheck,
  Truck,
  Users,
  WarningOctagon,
  CheckCircle as CheckCircleIcon,
} from '@phosphor-icons/react'
import { Card, SectionHead, StatusChip, deliveryStatusStyle } from '../../components/ui'
import { useAuth } from '../../auth/AuthProvider'
import { useDeliveries, useEscalations, useProfiles, useTasks } from '../../data/hooks'
import { deliveryIssueText } from '../../lib/deliveryIssues'
import type { TaskInstance } from '../../lib/types'
import { dueLabel, timeAgo } from '../../lib/format'
import { useOwnerCtx } from './OwnerLayout'
import { ApprovalCard, storeCompliance, useNames, useAssigneeLabel } from './shared'
import { isOnline, useUserStoreRoles } from '../../data/ownerExtras'
import { TaskDetailModal, TaskListModal } from './TaskDetailModal'
import { DeliveryDetailModal } from './DeliveryDetailModal'

export default function Dashboard() {
  const { storeId } = useOwnerCtx()
  const { stores } = useAuth()
  const navigate = useNavigate()
  // look-ups: a KPI tile opens its list of tasks; a row anywhere opens the task itself
  const [list, setList] = useState<{ title: string; sub?: string; tasks: TaskInstance[] } | null>(null)
  const [open, setOpen] = useState<TaskInstance | null>(null)
  // by id, so the modal shows the live row (realtime refetches) rather than a stale snapshot
  const [openDeliveryId, setOpenDeliveryId] = useState<string | null>(null)
  const { data: allTasks } = useTasks({ storeId: 'all' })
  const { data: deliveries } = useDeliveries(storeId)
  const { data: escalations } = useEscalations(storeId)
  const { data: profiles } = useProfiles()
  const { data: storeRoles } = useUserStoreRoles()
  const { userName, storeName } = useNames()
  const assigneeLabel = useAssigneeLabel()

  const tasks = useMemo(
    () => (allTasks ?? []).filter((t) => storeId === 'all' || t.store_id === storeId),
    [allTasks, storeId],
  )

  const active = tasks.filter((t) => ['assigned', 'in_progress', 'rejected'].includes(t.status))
  const completedToday = tasks.filter((t) => t.completed_at && isToday(new Date(t.completed_at)))
  const pendingReview = tasks.filter((t) => t.status === 'submitted')
  // missed tasks are final and pile up forever, so the dashboard shows only fresh ones (missed in
  // the last 24 h); older ones live in Admin → Tasks → Missed and Reports
  const now = Date.now()
  const recentlyMissed = (t: TaskInstance) =>
    t.status === 'missed' && new Date(t.cutoff_at ?? t.due_at ?? t.created_at).getTime() > now - 24 * 3600e3
  const overdue = tasks.filter(
    (t) =>
      recentlyMissed(t) ||
      (['assigned', 'in_progress', 'rejected'].includes(t.status) && t.due_at && new Date(t.due_at).getTime() < now),
  )
  // compliance over the last 30 days (Reports' default range), not all time
  const since = now - 30 * 24 * 3600e3
  const recentTasks = (allTasks ?? []).filter(
    (t) => new Date(t.due_at ?? t.created_at).getTime() >= since,
  )
  const visibleStores = storeId === 'all' ? stores : stores.filter((s) => s.id === storeId)
  const compliance =
    visibleStores.length === 0
      ? 100
      : Math.round(
          visibleStores.reduce((a, s) => a + storeCompliance(recentTasks, s.id), 0) / visibleStores.length,
        )

  const scopeLabel = storeId === 'all' ? 'all stores' : storeName(storeId)
  const kpis: {
    label: string
    value: number | string
    Icon: typeof ListBullets
    c: string
    b: string
    onLook: () => void
    hint: string
  }[] = [
    {
      label: 'Active tasks',
      value: active.length,
      Icon: ListBullets,
      c: '#3B82F6',
      b: '#EAF1FE',
      hint: 'Open, in-progress and returned tasks',
      onLook: () => setList({ title: 'Active tasks', sub: scopeLabel, tasks: active }),
    },
    {
      label: 'Completed today',
      value: completedToday.length,
      Icon: CheckCircle,
      c: '#16B364',
      b: '#E7F7EF',
      hint: 'Tasks completed or approved today',
      onLook: () => setList({ title: 'Completed today', sub: scopeLabel, tasks: completedToday }),
    },
    {
      label: 'Pending review',
      value: pendingReview.length,
      Icon: SealCheck,
      c: '#F59E0B',
      b: '#FEF3E2',
      hint: 'Submitted tasks waiting for a verdict',
      onLook: () => setList({ title: 'Pending review', sub: scopeLabel, tasks: pendingReview }),
    },
    {
      label: 'Overdue',
      value: overdue.length,
      Icon: ClockCountdown,
      c: '#E5484D',
      b: '#FCEBEC',
      hint: 'Open tasks past their due time, plus tasks missed in the last 24 h (older ones: Admin → Tasks → Missed)',
      onLook: () => setList({ title: 'Overdue & missed', sub: scopeLabel, tasks: overdue }),
    },
    {
      label: 'Compliance',
      value: `${compliance}%`,
      Icon: ShieldCheck,
      c: '#7C3AED',
      b: '#F1EBFC',
      hint: 'Last 30 days · open the Reports page',
      onLook: () => navigate('/owner/reports'),
    },
  ]

  const onlineStaff = (profiles ?? []).filter(isOnline)
  const onlineInStore = (sid: string) =>
    onlineStaff.filter((p) =>
      (storeRoles ?? []).some((r) => r.user_id === p.id && r.store_id === sid),
    ).length
  // awaiting action: logged (review) or verified but not yet approved / rejected — any day
  const pendingDeliveries = (deliveries ?? []).filter((d) => d.status === 'review' || d.status === 'verified')
  const openDelivery = openDeliveryId ? (deliveries ?? []).find((d) => d.id === openDeliveryId) ?? null : null

  return (
    <div className="animate-fade">
      {/* KPI row */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4 xl:grid-cols-5">
        {kpis.map((k) => (
          <button
            key={k.label}
            onClick={k.onLook}
            title={k.hint}
            className="group relative overflow-hidden rounded-2xl border border-line bg-white p-[18px] text-left transition hover:border-brand/40 hover:shadow-[0_8px_24px_rgba(15,20,32,.08)]"
          >
            <div className="absolute bottom-0 left-0 top-0 w-1" style={{ background: k.c }} />
            <div className="mb-3 flex items-center justify-between">
              <div
                className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px]"
                style={{ background: k.b }}
              >
                <k.Icon size={19} weight="fill" color={k.c} />
              </div>
              <span className="flex items-center gap-1 text-[10.5px] font-semibold text-muted group-hover:text-brand">
                <MagnifyingGlass size={12} weight="bold" /> Look up
              </span>
            </div>
            <div className="font-display text-[32px] font-bold leading-none tracking-tight">
              {k.value}
            </div>
            <div className="mt-1.5 text-xs font-medium text-muted">{k.label}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1.55fr_1fr]">
        {/* LEFT */}
        <div className="flex flex-col gap-5">
          {/* Store status */}
          <div>
            <SectionHead
              title="Store status · live"
              right={<span className="text-[11.5px] text-muted">{visibleStores.length} stores</span>}
            />
            <div className="grid grid-cols-1 gap-[13px] sm:grid-cols-2 lg:grid-cols-3">
              {visibleStores.map((s) => {
                const comp = storeCompliance(allTasks ?? [], s.id)
                const dot = comp >= 92 ? '#16B364' : comp >= 80 ? '#F59E0B' : '#E5484D'
                const doneToday = (word: string) =>
                  (allTasks ?? []).some(
                    (t) =>
                      t.store_id === s.id &&
                      t.title.toLowerCase().includes(word) &&
                      ['submitted', 'completed', 'approved'].includes(t.status) &&
                      t.submitted_at &&
                      isToday(new Date(t.submitted_at)),
                  )
                const opening = doneToday('opening')
                const closing = doneToday('closing')
                const staffCount = onlineInStore(s.id)
                return (
                  <Card key={s.id} className="p-[15px]">
                    <div className="mb-2.5 flex items-center gap-2">
                      <span className="h-[9px] w-[9px] rounded-full" style={{ background: dot }} />
                      <span className="font-display text-[13.5px] font-bold">{s.name}</span>
                    </div>
                    <div className="mb-2.5 flex items-baseline gap-1.5">
                      <span
                        className="font-display text-[26px] font-bold tracking-tight"
                        style={{ color: dot }}
                      >
                        {comp}%
                      </span>
                      <span className="text-[10.5px] text-muted">compliance</span>
                    </div>
                    <div className="flex flex-col gap-1.5 text-[11.5px]">
                      <div className="flex items-center justify-between">
                        <span className="text-slate">Opening</span>
                        {opening ? (
                          <StatusChip text="Done ✓" color="#0E9152" bg="#E7F7EF" />
                        ) : (
                          <StatusChip text="Pending" color="#B45309" bg="#FEF3E2" />
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate">Closing</span>
                        {closing ? (
                          <StatusChip text="Done ✓" color="#0E9152" bg="#E7F7EF" />
                        ) : (
                          <StatusChip text="Tonight" color="#5B6478" bg="#F0F1F4" />
                        )}
                      </div>
                      <div className="flex items-center justify-between border-t border-ink/5 pt-1.5">
                        <span className="flex items-center gap-1 text-slate">
                          <Users size={12} /> Online now
                        </span>
                        <span className="font-semibold">{staffCount}</span>
                      </div>
                    </div>
                  </Card>
                )
              })}
            </div>
          </div>

          {/* Deliveries */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink/5 px-[17px] py-[15px]">
              <div className="flex items-center gap-2">
                <Truck size={16} weight="fill" color="#3B82F6" />
                <h3 className="text-sm font-bold">Pending deliveries</h3>
              </div>
              <span className="text-[11.5px] text-muted">{pendingDeliveries.length} awaiting review</span>
            </div>
            {pendingDeliveries.map((d) => {
              const st = deliveryStatusStyle[d.status]
              return (
                <button
                  key={d.id}
                  onClick={() => setOpenDeliveryId(d.id)}
                  className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-b border-ink/5 px-[17px] py-3 text-left transition hover:bg-canvas sm:grid-cols-[1.4fr_1fr_.9fr_auto]"
                >
                  <div>
                    <div className="text-[13px] font-semibold">{d.supplier}</div>
                    <div className="text-[11px] text-muted">
                      {storeName(d.store_id)} · Inv #{d.invoice_no}
                    </div>
                  </div>
                  <div
                    className="hidden text-xs sm:block"
                    style={{
                      color: deliveryIssueText(d) ? '#E5484D' : '#8B93A4',
                      fontWeight: deliveryIssueText(d) ? 700 : 400,
                    }}
                  >
                    {deliveryIssueText(d) ?? '—'}
                  </div>
                  <div className="col-span-2 text-[11.5px] text-muted sm:col-span-1">
                    {userName(d.submitted_by)} · {timeAgo(d.submitted_at)}
                    {deliveryIssueText(d) && (
                      <span className="font-bold text-danger sm:hidden"> · {deliveryIssueText(d)}</span>
                    )}
                  </div>
                  <StatusChip text={st.label} color={st.c} bg={st.b} />
                </button>
              )
            })}
            {pendingDeliveries.length === 0 && (
              <div className="p-8 text-center text-xs text-muted">No deliveries awaiting review.</div>
            )}
          </Card>

          {/* Overdue */}
          <Card className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-ink/5 px-[17px] py-[15px]">
              <ClockCountdown size={16} weight="fill" color="#E5484D" />
              <h3 className="text-sm font-bold">Overdue &amp; missed</h3>
              <span className="text-[11px] text-muted">missed: last 24 h</span>
              <span className="ml-auto rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                {overdue.length}
              </span>
            </div>
            {overdue.map((o) => (
              <button
                key={o.id}
                onClick={() => setOpen(o)}
                className="flex w-full items-center gap-3 border-b border-ink/5 px-[17px] py-3 text-left transition hover:bg-canvas"
              >
                <span className="h-2 w-2 flex-none rounded-full bg-danger" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold">{o.title}</div>
                  <div className="text-[11px] text-muted">
                    {storeName(o.store_id)} · {assigneeLabel(o)}
                  </div>
                </div>
                <span className="text-[11.5px] font-semibold text-danger">{dueLabel(o).text}</span>
              </button>
            ))}
            {overdue.length === 0 && (
              <div className="p-8 text-center text-xs text-muted">Nothing overdue. 🎉</div>
            )}
          </Card>
        </div>

        {/* RIGHT */}
        <div className="flex flex-col gap-5">
          {/* Approvals */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink/5 px-[17px] py-[15px]">
              <div className="flex items-center gap-2">
                <SealCheck size={16} weight="fill" color="#FF5A2D" />
                <h3 className="text-sm font-bold">Pending approvals</h3>
              </div>
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">
                {pendingReview.length}
              </span>
            </div>
            {pendingReview.length === 0 ? (
              <div className="px-[17px] py-8 text-center text-muted">
                <CheckCircleIcon size={30} color="#16B364" className="mx-auto" />
                <div className="mt-2 text-[12.5px]">All caught up — nothing to approve.</div>
              </div>
            ) : (
              pendingReview.slice(0, 4).map((t) => (
                <ApprovalCard key={t.id} task={t} onOpen={() => setOpen(t)} />
              ))
            )}
            {pendingReview.length > 4 && (
              <button
                onClick={() =>
                  setList({ title: 'Pending review', sub: scopeLabel, tasks: pendingReview })
                }
                className="w-full px-[17px] py-3 text-center text-[12px] font-semibold text-brand hover:bg-canvas"
              >
                View all {pendingReview.length} awaiting review →
              </button>
            )}
          </Card>

          {/* Escalations */}
          <Card className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-ink/5 px-[17px] py-[15px]">
              <WarningOctagon size={16} weight="fill" color="#E5484D" />
              <h3 className="text-sm font-bold">Escalations</h3>
            </div>
            {(escalations ?? []).map((e) => {
              const color = e.level === 'critical' ? '#E5484D' : '#F59E0B'
              const bg = e.level === 'critical' ? '#FCEBEC' : '#FEF3E2'
              return (
                <div
                  key={e.id}
                  className="border-b border-ink/5 px-[17px] py-[13px]"
                  style={{ borderLeft: `3px solid ${color}` }}
                >
                  <div className="mb-0.5 flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold">{e.title}</span>
                    <span
                      className="rounded-full px-[7px] py-[2px] text-[9.5px] font-bold uppercase"
                      style={{ color, background: bg }}
                    >
                      {e.level}
                    </span>
                  </div>
                  <div className="text-[11.5px] leading-snug text-slate">{e.detail}</div>
                  <div className="mt-1 text-[10.5px] text-muted">
                    {storeName(e.store_id)} · Stage: {e.stage === 'owner' ? 'Owner' : 'Team Leader'} ·{' '}
                    {timeAgo(e.created_at)}
                  </div>
                </div>
              )
            })}
            {(escalations ?? []).length === 0 && (
              <div className="p-8 text-center text-xs text-muted">No open escalations.</div>
            )}
          </Card>

          {/* Compliance chart */}
          <Card className="p-[17px]">
            <div className="mb-3.5 flex items-center gap-2">
              <ChartBar size={16} weight="fill" color="#7C3AED" />
              <h3 className="text-sm font-bold">Compliance by store</h3>
            </div>
            <div className="flex flex-col gap-3">
              {stores.map((s) => {
                const comp = storeCompliance(allTasks ?? [], s.id)
                const dot = comp >= 92 ? '#16B364' : comp >= 80 ? '#F59E0B' : '#E5484D'
                return (
                  <div key={s.id}>
                    <div className="mb-1 flex justify-between text-[11.5px]">
                      <span className="font-medium">{s.name}</span>
                      <span className="font-bold" style={{ color: dot }}>
                        {comp}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-md bg-[#F0F1F4]">
                      <div
                        className="h-full rounded-md transition-all"
                        style={{ width: `${comp}%`, background: dot }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      </div>

      {list && <TaskListModal {...list} onClose={() => setList(null)} />}
      {open && <TaskDetailModal task={open} onClose={() => setOpen(null)} />}
      {openDelivery && <DeliveryDetailModal delivery={openDelivery} onClose={() => setOpenDeliveryId(null)} />}
    </div>
  )
}
