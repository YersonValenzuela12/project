import { useEffect, useState, type ReactNode } from 'react';
import { Phone, Mail, ClipboardList, Plus, X, Trash2, Link2, Inbox } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Card, Badge, Modal } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useModules } from '@/lib/modules';
import { logActivity } from '@/lib/activityLog';
import { cn } from '@/lib/utils';
import {
  KINDS, STATUSES, KIND_LABEL, KIND_LABEL_PLURAL, KIND_ACTION, STATUS_LABEL, STATUS_BADGE, EMAIL_RE,
  emptyToNull, toLocalInput, nowLocalInput, fromLocalInput, formatWhen, cleanSearch, searchFilter,
  type Kind, type Status,
} from '@/lib/customerServiceConfig';

const PAGE = 50;

type OrderRef = { id: string; code: string; client: string };
type Row = {
  id: string; kind: Kind; contact_at: string; client_name: string;
  contact_name: string | null; contact_phone: string | null; contact_email: string | null;
  subject: string; detail: string | null; status: Status; work_order_id: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  creator: { full_name: string } | null;
  work_order: { code: string; client: string } | null;
};

const KIND_ICON: Record<Kind, typeof Phone> = { CALL: Phone, EMAIL: Mail, REQUEST: ClipboardList };
const KIND_TONE: Record<Kind, string> = {
  CALL: 'bg-primary-50 text-primary-600',
  EMAIL: 'bg-violet-50 text-violet-600',
  REQUEST: 'bg-amber-50 text-amber-600',
};

// The module can be switched off (see app_modules). The database refuses access in that case; this only says so nicely.
export function CustomerServicePage({ externalQuery = '' }: { externalQuery?: string }) {
  const modules = useModules();
  if (!modules.loaded) return <div className="p-8 text-center text-sm text-ink-400">Cargando…</div>;
  if (!modules.has('customer_service')) return <div className="p-8 text-center text-sm text-ink-500">Este módulo no está disponible.</div>;
  return <CustomerServiceInner externalQuery={externalQuery} />;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'h-8 px-3 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 transition',
        active ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-ink-200 text-ink-600 hover:bg-ink-50',
      )}
    >
      {children}
    </button>
  );
}

function CustomerServiceInner({ externalQuery }: { externalQuery: string }) {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<'ALL' | Kind>('ALL');
  const [status, setStatus] = useState<'ALL' | Status>('ALL');
  const [term, setTerm] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // The search bar at the top of the app, with a short pause so it does not query on every key.
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(cleanSearch(externalQuery)), 300);
    return () => window.clearTimeout(t);
  }, [externalQuery]);

  const fetchPage = (from: number) => {
    let q = supabase
      .from('customer_interactions')
      .select('*, creator:profiles(full_name), work_order:work_orders(code, client)')
      .order('contact_at', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (kind !== 'ALL') q = q.eq('kind', kind);
    if (status !== 'ALL') q = q.eq('status', status);
    if (term) q = q.or(searchFilter(term));
    return q;
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchPage(0).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err) { setError('No se pudieron cargar los registros.'); setRows([]); setHasMore(false); }
      else { setRows((data ?? []) as unknown as Row[]); setHasMore((data ?? []).length === PAGE); }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [kind, status, term, reloadKey]);

  const loadMore = async () => {
    setLoadingMore(true);
    const { data, error: err } = await fetchPage(rows.length);
    if (err) setError('No se pudieron cargar más registros.');
    else {
      const more = (data ?? []) as unknown as Row[];
      setRows((prev) => [...prev, ...more.filter((m) => !prev.some((p) => p.id === m.id))]);
      setHasMore(more.length === PAGE);
    }
    setLoadingMore(false);
  };

  if (!profile) return null;
  const filtered = kind !== 'ALL' || status !== 'ALL' || term !== '';

  return (
    <div>
      <PageHeader
        title="Atención al cliente"
        subtitle="Registro de llamadas, correos y requerimientos de los clientes"
        breadcrumbs={['Inicio', profile.role === 'admin' ? 'Administrador' : 'Coordinador', 'Atención al cliente']}
        actions={<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={15} /> Nuevo registro</button>}
      />

      <div className="space-y-2 mb-4">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Chip active={kind === 'ALL'} onClick={() => setKind('ALL')}>Todos</Chip>
          {KINDS.map((k) => <Chip key={k} active={kind === k} onClick={() => setKind(k)}>{KIND_LABEL_PLURAL[k]}</Chip>)}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Chip active={status === 'ALL'} onClick={() => setStatus('ALL')}>Cualquier estado</Chip>
          {STATUSES.map((s) => <Chip key={s} active={status === s} onClick={() => setStatus(s)}>{STATUS_LABEL[s]}</Chip>)}
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-ink-400">Cargando…</div>
      ) : error ? (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-3 text-sm text-red-700">{error}</div>
      ) : rows.length === 0 ? (
        <Card>
          <div className="py-10 text-center">
            <div className="mx-auto h-12 w-12 rounded-xl bg-ink-100 text-ink-400 flex items-center justify-center mb-3"><Inbox size={22} /></div>
            <p className="text-sm font-semibold text-ink-900">{filtered ? 'No hay registros con esos filtros.' : 'Aún no hay registros.'}</p>
            {!filtered && <p className="text-xs text-ink-500 mt-1">Usa «Nuevo registro» para agregar la primera llamada, correo o requerimiento.</p>}
          </div>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => {
            const Icon = KIND_ICON[r.kind];
            return (
              <button key={r.id} type="button" onClick={() => setEditing(r)} className="block w-full text-left">
                <Card className="hover:shadow-card-md transition">
                  <div className="flex items-start gap-3">
                    <div className={cn('h-10 w-10 rounded-xl flex items-center justify-center shrink-0', KIND_TONE[r.kind])}><Icon size={18} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-ink-900 truncate">{r.subject}</p>
                        <Badge className={STATUS_BADGE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                      </div>
                      <p className="text-xs text-ink-600 mt-0.5 truncate">{r.client_name}{r.contact_name ? ` · ${r.contact_name}` : ''}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-ink-500">
                        <span>{KIND_LABEL[r.kind]}</span>
                        <span>{formatWhen(r.contact_at)}</span>
                        {r.contact_phone && <span>{r.contact_phone}</span>}
                        {r.work_order && <span className="inline-flex items-center gap-1"><Link2 size={11} /> {r.work_order.code}</span>}
                        {r.creator?.full_name && <span>Registró: {r.creator.full_name}</span>}
                      </div>
                    </div>
                  </div>
                </Card>
              </button>
            );
          })}
          {hasMore && (
            <button className="btn-secondary w-full" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Cargando…' : 'Ver registros más antiguos'}
            </button>
          )}
        </div>
      )}

      {editing && (
        <InteractionModal
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setReloadKey((k) => k + 1); }}
        />
      )}
    </div>
  );
}

function Field({ label, required, hint, className, children }: { label: string; required?: boolean; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label className="label">{label}{required ? ' *' : ''}</label>
      {children}
      {hint && <p className="text-[11px] text-ink-400 mt-1">{hint}</p>}
    </div>
  );
}

// Links an EXISTING work order (a reference only: nothing is copied from the order and the order is never changed).
function WorkOrderPicker({ value, onChange }: { value: OrderRef | null; onChange: (v: OrderRef | null) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<OrderRef[]>([]);
  const [searching, setSearching] = useState(false);
  const term = cleanSearch(q);

  useEffect(() => {
    if (term.length < 2) { setResults([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const { data } = await supabase
        .from('work_orders')
        .select('id, code, client')
        .or(`code.ilike.%${term}%,client.ilike.%${term}%`)
        .order('code', { ascending: false })
        .limit(8);
      if (!cancelled) { setResults((data ?? []) as unknown as OrderRef[]); setSearching(false); }
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [term]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm">
        <span className="truncate flex items-center gap-1.5"><Link2 size={14} className="text-ink-400 shrink-0" /><b className="text-ink-900">{value.code}</b><span className="text-ink-600 truncate">· {value.client}</span></span>
        <button type="button" onClick={() => onChange(null)} className="text-ink-400 hover:text-ink-700 shrink-0" aria-label="Quitar la orden vinculada"><X size={16} /></button>
      </div>
    );
  }
  return (
    <div>
      <input className="input" placeholder="Buscar por código o cliente…" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <div className="mt-1 rounded-lg border border-ink-200 bg-white shadow-sm divide-y divide-ink-100 max-h-48 overflow-y-auto">
          {results.map((o) => (
            <button key={o.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-ink-50" onClick={() => { onChange(o); setQ(''); setResults([]); }}>
              <b className="text-ink-900">{o.code}</b> <span className="text-ink-600">· {o.client}</span>
            </button>
          ))}
        </div>
      )}
      {!searching && term.length >= 2 && results.length === 0 && <p className="text-[11px] text-ink-400 mt-1">No se encontraron órdenes.</p>}
    </div>
  );
}

function InteractionModal({ row, onClose, onSaved }: { row: Row | null; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const isNew = row === null;
  const [kind, setKind] = useState<Kind>(row?.kind ?? 'CALL');
  const [contactAt, setContactAt] = useState(row ? toLocalInput(row.contact_at) : nowLocalInput());
  const [status, setStatus] = useState<Status>(row?.status ?? 'OPEN');
  const [client, setClient] = useState(row?.client_name ?? '');
  const [contactName, setContactName] = useState(row?.contact_name ?? '');
  const [phone, setPhone] = useState(row?.contact_phone ?? '');
  const [email, setEmail] = useState(row?.contact_email ?? '');
  const [subject, setSubject] = useState(row?.subject ?? '');
  const [detail, setDetail] = useState(row?.detail ?? '');
  const [linked, setLinked] = useState<OrderRef | null>(row?.work_order_id && row.work_order ? { id: row.work_order_id, code: row.work_order.code, client: row.work_order.client } : null);
  const [clientOptions, setClientOptions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Suggestions only: the client names that already appear in work orders and earlier records. Nothing is created from them.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.from('work_orders').select('client').not('client', 'is', null).limit(1000),
      supabase.from('customer_interactions').select('client_name').limit(1000),
    ]).then(([a, b]) => {
      if (cancelled) return;
      const seen = new Map<string, string>();
      [...(a.data ?? []).map((x: any) => x.client), ...(b.data ?? []).map((x: any) => x.client_name)].forEach((n) => {
        const t = String(n ?? '').trim();
        if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
      });
      setClientOptions([...seen.values()].sort((x, y) => x.localeCompare(y, 'es')));
    });
    return () => { cancelled = true; };
  }, []);

  if (!profile) return null;
  const canDelete = !isNew && (profile.role === 'admin' || row.created_by === profile.id);

  const save = async () => {
    setError('');
    const clientT = client.trim();
    const subjectT = subject.trim();
    const emailT = email.trim();
    if (!clientT) { setError('Escribe el nombre del cliente.'); return; }
    if (!subjectT) { setError('Escribe el asunto.'); return; }
    if (!contactAt) { setError('Indica la fecha y la hora del contacto.'); return; }
    if (emailT && !EMAIL_RE.test(emailT)) { setError('El correo no tiene un formato válido.'); return; }

    setSaving(true);
    const payload = {
      kind,
      contact_at: fromLocalInput(contactAt),
      client_name: clientT,
      contact_name: emptyToNull(contactName),
      contact_phone: emptyToNull(phone),
      contact_email: emptyToNull(emailT),
      subject: subjectT,
      detail: emptyToNull(detail),
      status,
      work_order_id: linked?.id ?? null,
    };
    const res = isNew
      ? await supabase.from('customer_interactions').insert({ ...payload, created_by: profile.id }).select('id').single()
      : await supabase.from('customer_interactions').update(payload).eq('id', row.id).select('id').single();
    setSaving(false);
    if (res.error) {
      setError(isNew ? 'No se pudo guardar el registro.' : 'No se pudo guardar: puede que ya no tengas permiso sobre este registro.');
      return;
    }
    await logActivity({
      actorName: profile.full_name,
      action: isNew
        ? `registró ${KIND_ACTION[kind]} de atención al cliente`
        : row.status !== status ? `cambió un registro de atención al cliente a «${STATUS_LABEL[status]}»` : 'editó un registro de atención al cliente',
      target: 'customer_service',
      detail: `${clientT} · ${subjectT}`,
    });
    onSaved();
  };

  const remove = async () => {
    if (!row) return;
    setSaving(true);
    const { data, error: err } = await supabase.from('customer_interactions').delete().eq('id', row.id).select('id');
    setSaving(false);
    if (err || !data || data.length === 0) { setError('No se pudo eliminar: solo quien lo registró o un administrador puede hacerlo.'); setConfirmDelete(false); return; }
    await logActivity({ actorName: profile.full_name, action: 'eliminó un registro de atención al cliente', target: 'customer_service', detail: `${row.client_name} · ${row.subject}` });
    onSaved();
  };

  const footer = confirmDelete ? (
    <>
      <span className="mr-auto text-sm text-ink-700 self-center">¿Eliminar este registro?</span>
      <button className="btn-secondary" onClick={() => setConfirmDelete(false)} disabled={saving}>No</button>
      <button className="btn-primary !bg-red-600 hover:!bg-red-700" onClick={remove} disabled={saving}>{saving ? 'Eliminando…' : 'Sí, eliminar'}</button>
    </>
  ) : (
    <>
      {canDelete && (
        <button className="mr-auto h-9 px-3 rounded-lg text-sm font-medium text-red-600 border border-red-200 hover:bg-red-50 flex items-center gap-1.5" onClick={() => setConfirmDelete(true)} disabled={saving}>
          <Trash2 size={15} /> Eliminar
        </button>
      )}
      <button className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
      <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
    </>
  );

  return (
    <Modal open onClose={onClose} title={isNew ? 'Nuevo registro' : 'Registro de atención'} size="lg" footer={footer}>
      {error && <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-3 text-sm text-red-700">{error}</div>}

      <div className="space-y-4">
        <Field label="Tipo" required>
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => {
              const Icon = KIND_ICON[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    'h-11 rounded-lg border text-sm font-medium flex items-center justify-center gap-1.5 transition',
                    kind === k ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-ink-200 text-ink-600 hover:bg-ink-50',
                  )}
                >
                  <Icon size={15} /> {KIND_LABEL[k]}
                </button>
              );
            })}
          </div>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Fecha y hora del contacto" required>
            <input type="datetime-local" className="input" value={contactAt} onChange={(e) => setContactAt(e.target.value)} />
          </Field>
          <Field label="Estado">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
        </div>

        <Field label="Cliente" required>
          <input className="input" list="cs-clients" maxLength={200} value={client} onChange={(e) => setClient(e.target.value)} />
          <datalist id="cs-clients">{clientOptions.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Persona de contacto"><input className="input" maxLength={200} value={contactName} onChange={(e) => setContactName(e.target.value)} /></Field>
          <Field label="Teléfono"><input className="input" type="tel" inputMode="tel" maxLength={50} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Correo"><input className="input" type="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        </div>

        <Field label="Asunto" required><input className="input" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Detalle"><textarea className="input min-h-[110px] resize-y" maxLength={5000} value={detail} onChange={(e) => setDetail(e.target.value)} /></Field>

        <Field label="Orden de trabajo relacionada" hint="Opcional. Solo se vincula una orden que ya existe; no se copian ni se cambian datos de la orden.">
          <WorkOrderPicker value={linked} onChange={setLinked} />
        </Field>

        {row && (
          <p className="text-[11px] text-ink-400">
            Registrado{row.creator?.full_name ? ` por ${row.creator.full_name}` : ''} el {formatWhen(row.created_at)}
            {row.updated_at !== row.created_at ? ` · última edición ${formatWhen(row.updated_at)}` : ''}
          </p>
        )}
      </div>
    </Modal>
  );
}
