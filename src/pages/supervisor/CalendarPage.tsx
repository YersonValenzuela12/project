import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus, Filter, Lock } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Card, Badge, Avatar } from '@/components/ui';
import { cn } from '@/lib/utils';
import { priorityColor } from '@/data/mockData';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { WorkOrderFormModal } from '@/components/WorkOrderFormModal';

const HOURS = ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17'];
const hourHeight = 56;

const ROLE_BREADCRUMB: Record<string, string> = {
  admin: 'Administrator',
  supervisor: 'Supervisor',
  coordinador: 'Coordinador',
};

// Local calendar date as "YYYY-MM-DD". toISOString() converts to UTC, which in Lima is already "tomorrow" after 7 pm,
// and that moved every order one column to the side in the evening.
const pad2 = (n: number) => String(n).padStart(2, '0');
const toLocalIso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseLocalIso = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

function getWeekDays(offset: number) {
  const now = new Date();
  const day = now.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday + offset * 7);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push({
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dateLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      iso: toLocalIso(d),
    });
  }
  return days;
}

function weekRangeLabel(days: { iso: string }[]) {
  const first = parseLocalIso(days[0].iso);
  const last = parseLocalIso(days[days.length - 1].iso);
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `${first.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${fmt(last)}`;
}

function useSelectedDay(weekOffset: number, days: { iso: string }[]) {
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  useEffect(() => {
    const todayIso = toLocalIso(new Date());
    const idx = days.findIndex((d) => d.iso === todayIso);
    setSelectedDayIdx(idx >= 0 ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekOffset]);
  return [selectedDayIdx, setSelectedDayIdx] as const;
}

function DayChips({
  days, selectedDayIdx, setSelectedDayIdx, ordersByDay,
}: {
  days: { iso: string; label: string; dateLabel: string }[];
  selectedDayIdx: number;
  setSelectedDayIdx: (i: number) => void;
  ordersByDay: (iso: string) => any[];
}) {
  const todayIso = toLocalIso(new Date());
  return (
    <div className="flex md:hidden gap-1.5 mb-4">
      {days.map((d, i) => {
        const count = ordersByDay(d.iso).length;
        const isToday = d.iso === todayIso;
        const active = selectedDayIdx === i;
        return (
          <button
            key={d.iso}
            onClick={() => setSelectedDayIdx(i)}
            className={cn(
              'flex-1 rounded-lg px-1 py-2 text-center border transition',
              active ? 'bg-primary-600 border-primary-600 text-white' : 'bg-white border-ink-200 text-ink-700',
            )}
          >
            <div className={cn('text-[10px] font-medium', active ? 'text-white/80' : 'text-ink-400')}>{d.label}</div>
            <div className={cn('text-sm font-bold', isToday && !active && 'text-primary-600')}>{d.dateLabel.split(' ')[1]}</div>
            <div className={cn('h-1 w-1 rounded-full mx-auto mt-1', count > 0 ? (active ? 'bg-white' : 'bg-primary-500') : 'bg-transparent')} />
          </button>
        );
      })}
    </div>
  );
}

function AgendaList({ orders, onSelect, techMap }: { orders: any[]; onSelect: (w: any) => void; techMap?: Map<string, any> }) {
  const sorted = [...orders].sort((a, b) => (a.scheduled_time ?? '').localeCompare(b.scheduled_time ?? ''));
  if (sorted.length === 0) {
    return <div className="md:hidden p-8 text-center text-sm text-ink-400 bg-white rounded-xl border border-ink-100">No jobs scheduled this day.</div>;
  }
  return (
    <div className="md:hidden space-y-2">
      {sorted.map((w) => {
        const tech = techMap && w.technician_id ? techMap.get(w.technician_id) : null;
        return (
          <button
            key={w.id}
            onClick={() => onSelect(w)}
            className="w-full text-left bg-white border border-ink-100 rounded-xl p-3 flex gap-3 hover:border-primary-300 transition"
          >
            <span className={cn('w-1.5 rounded-full shrink-0', serviceBg(w.service_type))} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink-900">{w.scheduled_time}</span>
                <Badge className={cn('text-[10px]', priorityColor(w.priority))}>{w.priority}</Badge>
              </div>
              <div className="text-sm font-medium text-ink-800 truncate mt-0.5">{w.client}</div>
              <div className="text-xs text-ink-500 truncate">
                {w.service_type}{tech ? ` · ${tech.full_name}` : techMap ? ' · Unassigned' : ''}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

type DayInfo = { label: string; dateLabel: string; iso: string };
type CardCtx = { compact: boolean; mini: boolean };

// Week grid shared by both calendars. The day headings and the day columns live in ONE scroll area and use ONE column
// template, so a heading can never drift away from its column. The columns shrink with the width that is really
// available (the grid is measured, because the side menu may be open or closed) and the cards switch to a more compact
// layout when the columns get narrow.
function WeekGrid({ days, renderDay }: { days: DayInfo[]; renderDay: (d: DayInfo, ctx: CardCtx) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const colWidth = (width - 56) / 7;
  const ctx: CardCtx = { compact: colWidth < 130, mini: colWidth < 96 };
  const template = `${ctx.compact ? 44 : 56}px repeat(7, minmax(0, 1fr))`;

  return (
    <Card pad={false} className="overflow-hidden hidden md:block">
      <div className="overflow-x-auto">
        <div ref={ref} className="min-w-[560px]">
          <div className="grid border-b border-ink-100 bg-ink-50/40" style={{ gridTemplateColumns: template }}>
            <div className="border-r border-ink-100" />
            {days.map((d) => (
              <div key={d.iso} className={cn('min-w-0 text-center border-r border-ink-100 last:border-r-0', ctx.compact ? 'px-1 py-2' : 'px-4 py-3')}>
                <div className="text-xs font-medium text-ink-500">{d.label}</div>
                <div className={cn('font-bold text-ink-900 truncate', ctx.compact ? 'text-xs' : 'text-sm')}>{d.dateLabel}</div>
              </div>
            ))}
          </div>

          <div className="grid" style={{ gridTemplateColumns: template }}>
            <div className="border-r border-ink-100 relative" style={{ height: hourHeight * HOURS.length }}>
              {HOURS.map((h) => (
                <div key={h} className="border-b border-ink-50 flex items-start justify-end pr-1.5 pt-0.5" style={{ height: hourHeight }}>
                  <span className="text-[10px] text-ink-400">{h}:00</span>
                </div>
              ))}
            </div>

            {days.map((d) => (
              <div key={d.iso} className="min-w-0 border-r border-ink-100 last:border-r-0 relative">
                <div className="relative" style={{ height: hourHeight * HOURS.length }}>
                  {HOURS.map((h) => (
                    <div key={h} className="border-b border-ink-50" style={{ height: hourHeight }} />
                  ))}
                  {renderDay(d, ctx)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function CalendarPage({
  onSelect,
  role = 'technician',
}: {
  onSelect: (w: any) => void;
  role?: 'admin' | 'supervisor' | 'coordinador' | 'technician';
}) {
  const canEdit = role === 'admin' || role === 'supervisor' || role === 'coordinador';
  return canEdit
    ? <TeamCalendar onSelect={onSelect} role={role as 'admin' | 'supervisor' | 'coordinador'} />
    : <MyCalendar onSelect={onSelect} />;
}

// ============================================================
// Simplified single-user view (technicians) — Google Calendar-style.
// ============================================================
function MyCalendar({ onSelect }: { onSelect: (w: any) => void }) {
  const { profile } = useAuth();
  const [weekOffset, setWeekOffset] = useState(0);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const days = getWeekDays(weekOffset);
  const [selectedDayIdx, setSelectedDayIdx] = useSelectedDay(weekOffset, days);

  useEffect(() => {
    if (!profile) return;
    (async () => {
      setLoading(true);
      const { data: primary } = await supabase.from('work_orders').select('*').eq('technician_id', profile.id);
      const { data: assigneeRows } = await supabase.from('work_order_assignees').select('work_order_id').eq('user_id', profile.id);
      const assignedIds = (assigneeRows ?? []).map((r: any) => r.work_order_id);
      const { data: viaAssignment } = assignedIds.length > 0
        ? await supabase.from('work_orders').select('*').in('id', assignedIds)
        : { data: [] as any[] };
      const merged = [...(primary ?? [])];
      for (const w of viaAssignment ?? []) {
        if (!merged.find((m) => m.id === w.id)) merged.push(w);
      }
      setOrders(merged);
      setLoading(false);
    })();
  }, [profile?.id]);

  return (
    <div>
      <PageHeader
        title=" Calendario Semanal de Trabajo"
        subtitle={`${weekRangeLabel(days)} · solo lectura`}
        breadcrumbs={['Inicio', 'Tecnico', 'Calendario']}
        actions={
          <div className="flex items-center bg-white border border-ink-200 rounded-lg">
            <button onClick={() => setWeekOffset((w) => w - 1)} className="h-9 w-9 flex items-center justify-center text-ink-500 hover:bg-ink-50 rounded-l-lg"><ChevronLeft size={16} /></button>
            <button onClick={() => setWeekOffset(0)} className="px-3 text-sm font-semibold text-ink-800 hover:bg-ink-50">{weekOffset === 0 ? 'Hoy' : 'Volver a hoy'}</button>
            <button onClick={() => setWeekOffset((w) => w + 1)} className="h-9 w-9 flex items-center justify-center text-ink-500 hover:bg-ink-50 rounded-r-lg"><ChevronRight size={16} /></button>
          </div>
        }
      />

      <div className="mb-4 flex items-center gap-2 text-xs text-ink-500 bg-ink-50 border border-ink-200 rounded-lg px-3 py-2">
        <Lock size={13} /> Vista lectura
      </div>

      {loading ? (
        <Card><div className="p-8 text-center text-sm text-ink-500">mejorando la experiencia de usuario…</div></Card>
      ) : (
        <>
          <DayChips
            days={days}
            selectedDayIdx={selectedDayIdx}
            setSelectedDayIdx={setSelectedDayIdx}
            ordersByDay={(iso) => orders.filter((w) => w.scheduled_date === iso)}
          />
          <div className="mb-4">
            <AgendaList orders={orders.filter((w) => w.scheduled_date === days[selectedDayIdx].iso)} onSelect={onSelect} />
          </div>

          <WeekGrid
            days={days}
            renderDay={(d, { compact, mini }) =>
              orders.filter((w) => w.scheduled_date === d.iso).map((w) => {
                const hourIdx = HOURS.indexOf((w.scheduled_time ?? '09:00').split(':')[0]);
                if (hourIdx < 0) return null;
                const top = hourIdx * hourHeight;
                const height = (w.duration_hrs ?? 1) * hourHeight - 4;
                return (
                  <button
                    key={w.id}
                    onClick={() => onSelect(w)}
                    title={`${w.scheduled_time} · ${w.client} · ${w.service_type}`}
                    className={cn('absolute rounded-md text-left text-white text-xs shadow-sm hover:shadow-md hover:opacity-90 transition overflow-hidden cursor-pointer', mini ? 'left-0.5 right-0.5 px-1 py-0.5' : 'left-1 right-1 px-2 py-1', serviceBg(w.service_type))}
                    style={{ top: top + 2, height: Math.max(height, 32) }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[10px]">{w.scheduled_time}</span>
                      {!compact && <Badge className={cn('text-[9px] py-0 px-1', priorityColor(w.priority))}>{w.priority}</Badge>}
                    </div>
                    <div className={cn('font-medium text-[11px] mt-0.5', compact ? 'line-clamp-2 leading-tight break-words' : 'truncate')}>{w.client}</div>
                    {!compact && <div className="text-[10px] opacity-90 truncate">{w.service_type}</div>}
                  </button>
                );
              })
            }
          />
        </>
      )}

      <Legend />
    </div>
  );
}

// ============================================================
// Team view (admin / supervisor / coordinador) — no per-technician rows
// (scales to any number of technicians). Filter by technician, click a
// job to edit.
// ============================================================
function TeamCalendar({ onSelect, role }: { onSelect: (w: any) => void; role: 'admin' | 'supervisor' | 'coordinador' }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [orders, setOrders] = useState<any[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [filterTech, setFilterTech] = useState('all');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const days = getWeekDays(weekOffset);
  const [selectedDayIdx, setSelectedDayIdx] = useSelectedDay(weekOffset, days);

  const fetchData = async () => {
    setLoading(true);
    const [ordersRes, techRes] = await Promise.all([
      supabase.from('work_orders').select('*').order('scheduled_date'),
      supabase.from('profiles').select('id, full_name, initials, avatar_color').eq('role', 'technician').order('full_name'),
    ]);
    if (ordersRes.data) setOrders(ordersRes.data);
    if (techRes.data) setTechnicians(techRes.data);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const handleSaved = () => { setCreateOpen(false); fetchData(); };

  const techMap = new Map(technicians.map((t) => [t.id, t]));
  const visibleOrders = filterTech === 'all' ? orders : orders.filter((w) => w.technician_id === filterTech);

  return (
    <div>
      <PageHeader
        title="Calendario Semanal de Trabajo"
        subtitle={`${weekRangeLabel(days)} · click para editar, reasignacion de tareas, o reprogramar`}
        breadcrumbs={['Home', ROLE_BREADCRUMB[role] ?? 'Administrator', 'Calendar']}
        actions={
          <>
            <div className="flex items-center bg-white border border-ink-200 rounded-lg">
              <button onClick={() => setWeekOffset((w) => w - 1)} className="h-9 w-9 flex items-center justify-center text-ink-500 hover:bg-ink-50 rounded-l-lg"><ChevronLeft size={16} /></button>
              <button onClick={() => setWeekOffset(0)} className="px-3 text-sm font-semibold text-ink-800 hover:bg-ink-50">{weekOffset === 0 ? 'Esta semana' : 'Volver a hoy'}</button>
              <button onClick={() => setWeekOffset((w) => w + 1)} className="h-9 w-9 flex items-center justify-center text-ink-500 hover:bg-ink-50 rounded-r-lg"><ChevronRight size={16} /></button>
            </div>
            <button className="btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> nuevo trabajo</button>
          </>
        }
      />

      <div className="mb-4 flex items-center gap-2">
        <Filter size={14} className="text-ink-400" />
        <select value={filterTech} onChange={(e) => setFilterTech(e.target.value)} className="input h-9 w-auto">
          <option value="all">Todos los tecnicos({technicians.length})</option>
          {technicians.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
        </select>
      </div>

      {loading ? (
        <Card><div className="p-8 text-center text-sm text-ink-500">Mejorando la experiencia de usuario…</div></Card>
      ) : (
        <>
          <DayChips
            days={days}
            selectedDayIdx={selectedDayIdx}
            setSelectedDayIdx={setSelectedDayIdx}
            ordersByDay={(iso) => visibleOrders.filter((w) => w.scheduled_date === iso)}
          />
          <div className="mb-4">
            <AgendaList orders={visibleOrders.filter((w) => w.scheduled_date === days[selectedDayIdx].iso)} onSelect={onSelect} techMap={techMap} />
          </div>

          <WeekGrid
            days={days}
            renderDay={(d, { compact, mini }) => {
              const dayOrders = visibleOrders.filter((w) => w.scheduled_date === d.iso);
              return dayOrders.map((w, idx) => {
                const hourIdx = HOURS.indexOf((w.scheduled_time ?? '09:00').split(':')[0]);
                if (hourIdx < 0) return null;
                const top = hourIdx * hourHeight;
                const height = (w.duration_hrs ?? 1) * hourHeight - 4;
                const tech = w.technician_id ? techMap.get(w.technician_id) : null;
                const overlapOffset = dayOrders.slice(0, idx).filter((o) => o.scheduled_time === w.scheduled_time).length * (mini ? 4 : 6);
                const edge = mini ? 2 : 4;
                return (
                  <button
                    key={w.id}
                    onClick={() => onSelect(w)}
                    title={`${w.scheduled_time} · ${w.client} · ${tech ? tech.full_name : 'Unassigned'}`}
                    className={cn('absolute rounded-md text-left text-white text-xs shadow-sm hover:shadow-md hover:opacity-95 hover:z-20 transition overflow-hidden cursor-pointer', mini ? 'px-1 py-0.5' : 'px-2 py-1', serviceBg(w.service_type))}
                    style={{ top: top + 2 + overlapOffset, left: edge + overlapOffset, right: edge, height: Math.max(height, 32) }}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-[10px]">{w.scheduled_time}</span>
                      {tech && !mini && <Avatar initials={tech.initials} color="bg-white/25" size="xs" />}
                    </div>
                    <div className={cn('font-medium text-[11px] mt-0.5', compact ? 'line-clamp-2 leading-tight break-words' : 'truncate')}>{w.client}</div>
                    {!compact && <div className="text-[10px] opacity-90 truncate">{tech ? tech.full_name : 'Unassigned'}</div>}
                  </button>
                );
              });
            }}
          />
        </>
      )}

      <Legend editable />

      {createOpen && <WorkOrderFormModal onClose={() => setCreateOpen(false)} onSaved={handleSaved} />}
    </div>
  );
}

function Legend({ editable = false }: { editable?: boolean }) {
  return (
    <div className="mt-4 flex items-center gap-4 flex-wrap text-xs text-ink-600">
      <span className="font-semibold text-ink-700">Tipos de Servicio:</span>
      {(['CCTV', 'Access Control', 'Fire Alarm', 'Fire Water', 'BMS', 'Electronic Security'] as const).map((s) => (
        <span key={s} className="flex items-center gap-1.5"><span className={cn('h-3 w-3 rounded', serviceBg(s))} />{s}</span>
      ))}
      {editable && <span className="ml-auto text-ink-400">Consejo: haz clic en un trabajo para reasignarlo, reprogramarlo o cambiar su estado.</span>}
    </div>
  );
}

function serviceBg(t: string): string {
  switch (t) {
    case 'CCTV': return 'bg-primary-600';
    case 'Access Control': return 'bg-cyan-600';
    case 'Fire Alarm': return 'bg-red-600';
    case 'Fire Water': return 'bg-orange-600';
    case 'BMS': return 'bg-violet-600';
    case 'Electronic Security': return 'bg-emerald-600';
  }
  return 'bg-ink-500';
}
