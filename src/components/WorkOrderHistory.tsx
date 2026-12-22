import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { statusLabel, type WOStatus } from '@/data/mockData';

type EventType = 'CREATED' | 'RESCHEDULED' | 'STATUS_CHANGED' | 'EDITED' | 'ASSIGNED' | 'UNASSIGNED';
type EventRow = {
  id: string;
  event_type: EventType;
  actor_id: string | null;
  details: Record<string, any>;
  created_at: string;
  actor: { full_name: string } | null;
};
type Person = { id: string; full_name: string };

const FIELD_LABEL: Record<string, string> = {
  client: 'Cliente', site: 'Lugar', address: 'Dirección', service_type: 'Tipo de servicio', priority: 'Prioridad',
  duration_hrs: 'Duración (hrs)', description: 'Descripción', equipment: 'Equipos', technician_id: 'Técnico principal',
};
// Long texts are listed by name only; short values are shown as "before → after".
const SHOW_VALUES = new Set(['client', 'site', 'service_type', 'priority', 'duration_hrs']);
const PRIORITY_ES: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta', urgent: 'Urgente' };
const SERVICE_ES: Record<string, string> = { 'Access Control': 'Control de Acceso', 'Fire Alarm': 'Alarma contra Incendio', 'Fire Water': 'Alarma de Agua', 'Electronic Security': 'Seguridad Electrónica' };

const fmtDay = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10).split('-').reverse().join('/') : '');
const fmtTime = (v: unknown) => (typeof v === 'string' ? v.slice(0, 5) : '');
const fmtWhen = (d: unknown, t: unknown) => [fmtDay(d), fmtTime(t) && `a las ${fmtTime(t)}`].filter(Boolean).join(' ');
const fmtStamp = (iso: string) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' });
const status = (s: unknown) => (typeof s === 'string' ? (statusLabel(s as WOStatus) ?? s) : '—');

// Turns one stored event into a sentence in Spanish. Nothing is guessed: only what the event recorded is shown.
function describe(e: EventRow, nameOf: (id: unknown) => string): { title: string; detail?: string } {
  const d = e.details ?? {};
  switch (e.event_type) {
    case 'CREATED':
      return { title: 'Se creó la orden', detail: d.code ? `Código ${d.code}` : undefined };
    case 'RESCHEDULED':
      return {
        title: 'Se reprogramó',
        detail: `${fmtWhen(d.from_date, d.from_time)} → ${fmtWhen(d.to_date, d.to_time)}${d.note ? ` · Motivo: ${d.note}` : ''}`,
      };
    case 'STATUS_CHANGED':
      return { title: `Estado: ${status(d.from)} → ${status(d.to)}` };
    case 'ASSIGNED':
      return { title: `Se asignó a ${nameOf(d.user_id)}`, detail: d.role === 'supervisor' ? 'Como supervisor' : 'Como técnico' };
    case 'UNASSIGNED':
      return { title: `Se quitó a ${nameOf(d.user_id)} de la orden` };
    default: {
      const parts = Object.entries(d).map(([field, ch]: [string, any]) => {
        const label = FIELD_LABEL[field] ?? field;
        if (field === 'technician_id') return `${label}: ${nameOf(ch?.from)} → ${nameOf(ch?.to)}`;
        if (!SHOW_VALUES.has(field)) return label;
        const show = (v: unknown) => (field === 'priority' ? PRIORITY_ES[String(v)] : field === 'service_type' ? SERVICE_ES[String(v)] : null) ?? (v === null || v === undefined || v === '' ? '—' : String(v));
        return `${label}: ${show(ch?.from)} → ${show(ch?.to)}`;
      });
      return { title: 'Se editó la orden', detail: parts.join(' · ') };
    }
  }
}

// History of one work order. It is read-only and starts from the day the history was switched on in the database.
export function WorkOrderHistory({ orderId, people }: { orderId: string; people: Person[] }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<EventRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFailed(false);
    supabase
      .from('work_order_events')
      .select('id, event_type, actor_id, details, created_at, actor:profiles(full_name)')
      .eq('work_order_id', orderId)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { setFailed(true); setRows([]); } else setRows((data ?? []) as unknown as EventRow[]);
      });
    return () => { cancelled = true; };
  }, [open, orderId]);

  const nameOf = (id: unknown) => people.find((p) => p.id === id)?.full_name ?? 'una persona';

  return (
    <details className="mt-4 rounded-lg border border-ink-200" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium text-ink-800">Historial de la orden</summary>
      <div className="px-3 pb-3">
        {rows === null ? (
          <p className="text-xs text-ink-400 py-2">Cargando…</p>
        ) : failed ? (
          <p className="text-xs text-red-600 py-2">No se pudo cargar el historial.</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-ink-500 py-2">Aún no hay cambios registrados. El historial comienza desde que se activó esta función; no incluye lo anterior.</p>
        ) : (
          <ol className="space-y-3 pt-1">
            {rows.map((e) => {
              const { title, detail } = describe(e, nameOf);
              return (
                <li key={e.id} className="border-l-2 border-ink-200 pl-3">
                  <p className="text-sm text-ink-900">{title}</p>
                  {detail && <p className="text-xs text-ink-600 mt-0.5">{detail}</p>}
                  <p className="text-[11px] text-ink-400 mt-0.5">{e.actor?.full_name ?? 'Sistema'} · {fmtStamp(e.created_at)}</p>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </details>
  );
}
