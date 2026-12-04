'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Check, Loader2, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { authFetch } from '@/lib/booking/client'
import { formatCalendarDate } from '@/lib/booking/dates'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

const endpoint = '/api/booking/treatment-reminders'
const pageSize = 24
const reminderLabels = { overdue: 'Vencido', today: 'Para hoy', tomorrow: 'Para mañana', future: 'Programado' }
const reminderStyles = {
  overdue: 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40',
  today: 'border-violet-200 bg-violet-50 dark:border-violet-800 dark:bg-violet-950/40',
  tomorrow: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  future: 'border-border bg-background',
}

function whatsappLink({ customer_name: name, customer_phone: phone, due_on: date, kind }) {
  if (!phone) return null
  let number = phone.replace(/\D/g, '')
  if (number.startsWith('00')) number = number.slice(2)
  else if (!phone.trim().startsWith('+')) {
    if (/^0\d{8,9}$/.test(number)) number = '595' + number.slice(1)
    else if (/^9\d{8}$/.test(number)) number = '595' + number
  }
  if (!/^[1-9]\d{7,14}$/.test(number)) return null
  const message = kind === 'overdue'
    ? 'Hola, ' + name + '. Ya llegó la fecha de tu próximo tratamiento. ¿Querés coordinar un turno?'
    : 'Hola, ' + name + '. Te recordamos que tu próximo tratamiento corresponde al ' + formatCalendarDate(date) + '. ¿Querés coordinar un turno?'
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(message)
}

export function useTreatmentReminders(supabase, enabled, url = endpoint) {
  const [response, setResponse] = useState(null)
  const [failedUrl, setFailedUrl] = useState(null)
  const request = useRef(null)

  const load = useCallback(async () => {
    if (!enabled) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const res = await authFetch(supabase, url, { cache: 'no-store', signal: controller.signal })
      if (!res.ok) throw new Error()
      const result = await res.json()
      if (!controller.signal.aborted) {
        setResponse({ url, data: result })
        setFailedUrl(null)
      }
    } catch {
      if (!controller.signal.aborted) setFailedUrl(url)
    }
  }, [supabase, enabled, url])

  useEffect(() => {
    if (!enabled) return
    load()
    const refresh = () => { if (document.visibilityState === 'visible') load() }
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      request.current?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [load, enabled])

  return { data: enabled && response?.url === url ? response.data : null, error: failedUrl === url, load }
}

export function TreatmentFollowups({ supabase, onUpdate }) {
  const [page, setPage] = useState(0)
  const feed = useTreatmentReminders(supabase, true, endpoint + '?scope=all&limit=' + pageSize + '&offset=' + page * pageSize)
  const total = feed.data?.total
  useEffect(() => {
    if (total != null && page > 0 && page * pageSize >= total) {
      setPage(Math.max(0, Math.ceil(total / pageSize) - 1))
    }
  }, [page, total])
  return <TreatmentNotifications supabase={supabase} feed={feed} onUpdate={onUpdate} page={page} setPage={setPage} />
}

export default function TreatmentNotifications({ supabase, feed, onUpdate, page, setPage }) {
  const { data, error, load } = feed
  const [busy, setBusy] = useState(null)
  const followup = page !== undefined

  const update = async (reminder, status) => {
    if (busy) return
    if (status === 'dismissed' && !window.confirm('¿Descartar el aviso de ' + reminder.customer_name + '?')) return
    setBusy(reminder.id)
    try {
      const res = await authFetch(supabase, endpoint + '/' + reminder.id, {
        method: 'PUT', body: JSON.stringify({ status }),
      })
      if (!res.ok) {
        if (res.status === 404) await Promise.all([load(), onUpdate?.()])
        const result = await res.json()
        throw new Error(result.error)
      }
      if (status === 'completed') toast.success('Tratamiento marcado como completado')
      if (status === 'dismissed') toast.success('Aviso descartado')
      await Promise.all([load(), onUpdate?.()])
    } catch (err) {
      toast.error(err.message || 'No se pudo actualizar el recordatorio.')
    } finally {
      setBusy(null)
    }
  }

  if (error && !data?.total) {
    return <Card><CardContent className="p-4 flex flex-wrap items-center gap-2 text-sm" role="alert">
      No se pudieron cargar los recordatorios.
      <Button size="sm" variant="outline" onClick={load}>Reintentar</Button>
    </CardContent></Card>
  }
  if (!data?.total) {
    if (!followup) return null
    return <Card><CardContent className="p-5 text-sm" role="status">
      {data ? 'No hay tratamientos pendientes de seguimiento.' : 'Cargando seguimientos…'}
    </CardContent></Card>
  }

  const urgentCount = Number(data.todayCount || 0) + Number(data.overdueCount || 0)
  const headline = data.overdueCount > 0
    ? `${data.overdueCount} ${data.overdueCount === 1 ? 'tratamiento vencido' : 'tratamientos vencidos'}`
    : data.todayCount > 0
      ? `${data.todayCount} ${data.todayCount === 1 ? 'tratamiento para hoy' : 'tratamientos para hoy'}`
      : `${data.tomorrowCount} ${data.tomorrowCount === 1 ? 'tratamiento para mañana' : 'tratamientos para mañana'}`
  const highlight = data.overdueCount > 0
    ? 'border-red-400 bg-red-50 dark:border-red-700 dark:bg-red-950/40'
    : urgentCount > 0
      ? 'border-violet-400 bg-violet-50 dark:border-violet-700 dark:bg-violet-950/40'
      : 'border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40'

  return (
    <Card className={followup ? '' : `border-2 shadow-md ${highlight}`}>
      {followup ? <CardHeader>
        <CardTitle>Seguimiento de tratamientos</CardTitle>
        <p className="text-sm text-muted-foreground">{data.total} {data.total === 1 ? 'tratamiento pendiente' : 'tratamientos pendientes'}</p>
      </CardHeader> : <CardHeader className="space-y-3 pb-4" role="status">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-white/80 p-2.5 text-violet-700 dark:bg-black/20 dark:text-violet-300">
            <Bell className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Próximos tratamientos</p>
            <CardTitle className="mt-1 text-xl leading-tight sm:text-2xl">{headline}</CardTitle>
            <p className="mt-1 text-sm">Revisá los avisos pendientes y marcá los tratamientos realizados.</p>
          </div>
          <Badge className="shrink-0 text-sm">{data.total}</Badge>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium">
          {data.todayCount > 0 && <span>{data.todayCount} para hoy</span>}
          {data.tomorrowCount > 0 && <span>{data.tomorrowCount} para mañana</span>}
          {data.overdueCount > 0 && <span className="font-medium text-red-700 dark:text-red-400">{data.overdueCount} {data.overdueCount === 1 ? 'vencido' : 'vencidos'}</span>}
        </div>
      </CardHeader>}
      <CardContent className="pb-5">
        {error && <p className="mb-2 text-sm text-muted-foreground" role="alert">No se pudo actualizar la lista. <button type="button" className="underline" onClick={load}>Reintentar</button></p>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.reminders.map(reminder => {
            const link = whatsappLink(reminder)
            return (
              <article key={reminder.id} className={'min-w-0 rounded-lg border p-4 space-y-3 shadow-sm ' + reminderStyles[reminder.kind]}>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3 className="text-base font-bold break-words min-w-0 sm:text-lg">{reminder.customer_name}</h3>
                  {reminder.status === 'contacted' && <Badge variant="outline">Avisado</Badge>}
                </div>
                <p className="text-sm font-medium">{reminderLabels[reminder.kind]} · {formatCalendarDate(reminder.due_on)}</p>
                {reminder.notes && <p className="text-sm whitespace-pre-wrap break-words">{reminder.notes}</p>}
                <div className="flex flex-wrap items-center gap-1.5">
                  {link && <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <a href={link} target="_blank" rel="noreferrer"><MessageCircle className="size-4" />Abrir WhatsApp</a>
                  </Button>}
                  {reminder.status === 'pending' && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => update(reminder, 'contacted')}>Marcar avisado</Button>}
                  <Button size="sm" variant="ghost" className="gap-1" disabled={!!busy} onClick={() => update(reminder, 'completed')}>
                    {busy === reminder.id ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}Completado
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => update(reminder, 'dismissed')}>Descartar</Button>
                </div>
              </article>
            )
          })}
        </div>
        {followup && data.total > pageSize && <nav aria-label="Páginas de seguimientos" className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" disabled={page === 0 || !!busy} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span className="text-sm">Página {page + 1} de {Math.ceil(data.total / pageSize)}</span>
          <Button variant="outline" size="sm" disabled={(page + 1) * pageSize >= data.total || !!busy} onClick={() => setPage(page + 1)}>Siguiente</Button>
        </nav>}
      </CardContent>
    </Card>
  )
}
