// Atención al cliente: tipos, textos y pequeñas utilidades (sin datos de ejemplo).

export type Kind = 'CALL' | 'EMAIL' | 'REQUEST';
export type Status = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

export const KINDS: Kind[] = ['CALL', 'EMAIL', 'REQUEST'];
export const STATUSES: Status[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];

export const KIND_LABEL: Record<Kind, string> = { CALL: 'Llamada', EMAIL: 'Correo', REQUEST: 'Requerimiento' };
export const KIND_LABEL_PLURAL: Record<Kind, string> = { CALL: 'Llamadas', EMAIL: 'Correos', REQUEST: 'Requerimientos' };
export const KIND_ACTION: Record<Kind, string> = { CALL: 'una llamada', EMAIL: 'un correo', REQUEST: 'un requerimiento' };

export const STATUS_LABEL: Record<Status, string> = { OPEN: 'Abierto', IN_PROGRESS: 'En seguimiento', RESOLVED: 'Resuelto' };
export const STATUS_BADGE: Record<Status, string> = {
  OPEN: 'bg-amber-50 text-amber-700',
  IN_PROGRESS: 'bg-blue-50 text-blue-700',
  RESOLVED: 'bg-emerald-50 text-emerald-700',
};

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const emptyToNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());

const pad = (n: number) => String(n).padStart(2, '0');

// <input type="datetime-local"> works with local time ("2026-12-11T09:30"); the database stores an exact instant.
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const nowLocalInput = () => toLocalInput(new Date().toISOString());
export const fromLocalInput = (v: string): string => new Date(v).toISOString();

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' });
}

// Text typed in a search box is put inside a filter string, so characters that have a meaning there are removed.
export const cleanSearch = (q: string): string => q.replace(/[,()%*\\"']/g, ' ').replace(/\s+/g, ' ').trim();

const SEARCH_COLUMNS = ['client_name', 'contact_name', 'contact_phone', 'contact_email', 'subject', 'detail'];
export const searchFilter = (term: string): string => SEARCH_COLUMNS.map((c) => `${c}.ilike.%${term}%`).join(',');
