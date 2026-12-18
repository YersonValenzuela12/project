import { useEffect, useState } from 'react';
import { Inbox, Loader2, CheckCircle2, Phone } from 'lucide-react';
import { StatCard } from '@/components/PageHeader';
import { supabase } from '@/lib/supabase';
import { useModules } from '@/lib/modules';

type Counts = { open: number; inProgress: number; resolved: number; today: number };

// Counters of the "Atención al cliente" module for the operations panel. Real counts only; it shows nothing at all
// when the module is switched off for this person or when the numbers cannot be loaded.
export function CustomerServiceCounters({ setPage }: { setPage: (p: string) => void }) {
  const modules = useModules();
  const allowed = modules.loaded && modules.has('customer_service');
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const since30Days = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const head = () => supabase.from('customer_interactions').select('id', { count: 'exact', head: true });

    Promise.all([
      head().eq('status', 'OPEN'),
      head().eq('status', 'IN_PROGRESS'),
      head().eq('status', 'RESOLVED').gte('contact_at', since30Days),
      head().gte('contact_at', startOfToday),
    ]).then((res) => {
      if (cancelled) return;
      if (res.some((r) => r.error)) { console.warn('[Atención al cliente] No se pudieron cargar los contadores.'); return; }
      setCounts({ open: res[0].count ?? 0, inProgress: res[1].count ?? 0, resolved: res[2].count ?? 0, today: res[3].count ?? 0 });
    });
    return () => { cancelled = true; };
  }, [allowed]);

  if (!allowed || !counts) return null;

  const go = () => setPage('customer_service');
  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-ink-900">Atención al cliente</h3>
        <button type="button" className="text-sm font-medium text-primary-600 hover:underline" onClick={go}>Ver todo</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button type="button" className="text-left" onClick={go}><StatCard label="Abiertos" value={counts.open} icon={Inbox} iconColor="bg-amber-50 text-amber-600" /></button>
        <button type="button" className="text-left" onClick={go}><StatCard label="En seguimiento" value={counts.inProgress} icon={Loader2} iconColor="bg-primary-50 text-primary-600" /></button>
        <button type="button" className="text-left" onClick={go}><StatCard label="Resueltos (30 días)" value={counts.resolved} icon={CheckCircle2} iconColor="bg-emerald-50 text-emerald-600" /></button>
        <button type="button" className="text-left" onClick={go}><StatCard label="Registros de hoy" value={counts.today} icon={Phone} iconColor="bg-blue-50 text-blue-600" /></button>
      </div>
      <p className="text-[11px] text-ink-400 mt-2">«Resueltos» cuenta los contactos de los últimos 30 días. «Registros de hoy» cuenta los contactos con fecha de hoy.</p>
    </div>
  );
}
