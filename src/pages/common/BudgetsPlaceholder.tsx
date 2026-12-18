import { Receipt } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Card } from '@/components/ui';
import { useModules } from '@/lib/modules';

// Budgets are not built yet. This screen only exists so that switching the module on has somewhere to land.
// It also re-checks the switch itself, so reaching it while the module is off shows nothing but a notice.
export function BudgetsPlaceholder() {
  const modules = useModules();

  if (!modules.loaded) {
    return <div className="p-8 text-center text-sm text-ink-400">Cargando…</div>;
  }
  if (!modules.has('budgets')) {
    return <div className="p-8 text-center text-sm text-ink-500">Este módulo no está disponible.</div>;
  }

  return (
    <div>
      <PageHeader title="Gestión de presupuestos" subtitle="Módulo en preparación" breadcrumbs={['Inicio', 'Presupuestos']} />
      <Card>
        <div className="py-10 text-center">
          <div className="mx-auto h-12 w-12 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center mb-3">
            <Receipt size={22} />
          </div>
          <p className="text-sm font-semibold text-ink-900">Este módulo está habilitado, pero todavía no tiene funciones.</p>
          <p className="text-xs text-ink-500 mt-1">Aquí aparecerán los presupuestos cuando se desarrolle el módulo.</p>
        </div>
      </Card>
    </div>
  );
}
