import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

// Configurable modules (see table app_modules). The database decides: a module counts as "on" only when it is
// switched on AND allowed for the signed-in person's role (function my_enabled_modules). If anything fails, every
// module stays hidden. Hiding a menu item is only the visible half: each module's own tables must also check
// module_enabled('<key>') in their security policies.
export function useModules() {
  const { profile } = useAuth();
  const [enabled, setEnabled] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!profile) { setEnabled(new Set()); setLoaded(false); return; }
    let cancelled = false;
    const load = () => {
      supabase.rpc('my_enabled_modules').then(({ data, error }) => {
        if (cancelled) return;
        setEnabled(new Set(error ? [] : ((data as string[] | null) ?? [])));
        setLoaded(true);
      });
    };
    load();
    // Picks up a change made while the app was open as soon as the person comes back to it.
    window.addEventListener('focus', load);
    return () => { cancelled = true; window.removeEventListener('focus', load); };
  }, [profile?.id]);

  return { has: (key: string) => enabled.has(key), loaded };
}
