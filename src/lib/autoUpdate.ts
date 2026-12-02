import { registerSW } from 'virtual:pwa-register'

/**
 * Automatic app updates.
 *
 * A new release is picked up without anyone tapping anything: the app checks for one when it
 * opens, every few minutes while open, and whenever it comes back to the foreground, then
 * reloads itself onto the new version.
 *
 * The one thing an update must never do is throw away work in progress, so the reload waits
 * while someone is in the middle of something — a task, temperature log, delivery, incident or
 * invoice screen, an open pop-up form, or typing in the last half minute. (Leaving the app for the
 * camera hides the page mid-task, so "hidden" is deliberately not treated as a safe moment.)
 * While it waits, a small bar offers "Update now"; the update applies by itself as soon as
 * they finish.
 */

const CHECK_EVERY_MS = 5 * 60_000
const RETRY_EVERY_MS = 3_000
/** never auto-reload twice in quick succession (guards against a reload loop) */
const MIN_GAP_MS = 60_000
const LAST_RELOAD_KEY = 'app-auto-update-at'
const BANNER_ID = 'sw-update-banner'

/** screens where a reload would lose what the member has entered */
const BUSY_PATHS = [
  '/staff/runner',
  '/staff/temp',
  '/staff/delivery',
  '/staff/incident',
  '/staff/invoice',
  '/staff/new',
  '/staff/success',
  '/staff/inbox/',
]

const TYPING_QUIET_MS = 30_000
let lastKeyAt = 0

function busy(): boolean {
  const path = window.location.pathname
  if (BUSY_PATHS.some((p) => path.startsWith(p))) return true
  // any pop-up form (template editor, new task, edit task, verify delivery, scanner…)
  if (document.querySelector('.fixed.inset-0:not(.lg\\:hidden)')) return true
  // typing somewhere (a message, a search, a form field) in the last half minute
  if (Date.now() - lastKeyAt < TYPING_QUIET_MS) return true
  return false
}

function recentlyReloaded(): boolean {
  try {
    const at = Number(sessionStorage.getItem(LAST_RELOAD_KEY) ?? 0)
    return Date.now() - at < MIN_GAP_MS
  } catch {
    return false
  }
}

function showBanner(onClick: () => void) {
  if (document.getElementById(BANNER_ID)) return
  const bar = document.createElement('div')
  bar.id = BANNER_ID
  bar.style.cssText =
    'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;background:#0F1420;color:#fff;padding:10px 14px;border-radius:14px;font:600 13px Inter,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);white-space:nowrap'
  bar.append('New version ready — updates when you finish')
  const btn = document.createElement('button')
  btn.textContent = 'Update now'
  btn.style.cssText =
    'background:#FF5A2D;color:#fff;border:0;padding:6px 14px;border-radius:9px;font:700 13px Inter,system-ui,sans-serif;cursor:pointer'
  btn.onclick = onClick
  bar.appendChild(btn)
  document.body.appendChild(bar)
}

export function startAutoUpdate() {
  let waiting = false
  window.addEventListener('keydown', () => (lastKeyAt = Date.now()), { capture: true, passive: true })
  let timer: number | undefined
  let reloading = false
  let registration: ServiceWorkerRegistration | undefined

  const apply = () => {
    try {
      sessionStorage.setItem(LAST_RELOAD_KEY, String(Date.now()))
    } catch {
      /* private mode: the gap guard is simply skipped */
    }
    // Reload ourselves the moment the new version takes control. The PWA helper's own reload
    // does not fire for an update found while the app was already open (it only handles the
    // one found at launch), which is exactly the case that matters for an app left open.
    navigator.serviceWorker?.addEventListener(
      'controllerchange',
      () => {
        if (reloading) return
        reloading = true
        window.location.reload()
      },
      { once: true },
    )
    // ask the waiting version to take over: through the helper, and directly as a belt-and-braces
    void updateSW(true)
    registration?.waiting?.postMessage({ type: 'SKIP_WAITING' })
  }

  const tryApply = () => {
    if (!waiting) return
    if (busy() || recentlyReloaded()) {
      // only bother the member with the bar when they are the reason for the wait
      if (busy()) showBanner(apply)
      return
    }
    window.clearInterval(timer)
    apply()
  }

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      tryApply()
      // not a safe moment: keep looking for one (finishing a task, closing a pop-up, …)
      window.clearInterval(timer)
      timer = window.setInterval(tryApply, RETRY_EVERY_MS)
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return
      registration = reg
      const check = () => {
        if (navigator.onLine) reg.update().catch(() => {})
      }
      // a phone can keep the installed app open for days: don't rely on a fresh launch
      window.setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
      window.addEventListener('online', check)
    },
  })
}
