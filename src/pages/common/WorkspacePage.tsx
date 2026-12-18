import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type KeyboardEvent as ReactKeyboardEvent, type CSSProperties, type ReactNode } from 'react';
import {
  FileText, Table as TableIcon, Plus, X, Share2, Trash2, Search, Archive, ArchiveRestore, Copy,
  History, CheckCircle2, ClipboardCopy, Type, Palette, AlignLeft, AlignCenter, AlignRight, Undo2, RotateCcw, Square,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Card, Avatar, Badge } from '@/components/ui';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { logActivity } from '@/lib/activityLog';

const TYPE_LABELS: Record<string, string> = { note: 'Bloc', table: 'Tabla' };
const CELL_TYPE_LABELS: Record<string, string> = { text: 'Texto', number: 'Número', date: 'Fecha', status: 'Estado' };
const STATUS_OPTIONS = ['Pendiente', 'En progreso', 'Completado'];

// ---------------------------------------------------------------------------
// Colors. Older tables stored a short key ("red", "blue"...); new picks store a
// hex value. resolveColor() understands both, so nothing already saved breaks.
// ---------------------------------------------------------------------------
const LEGACY_COLORS: Record<string, string> = {
  red: '#f4cccc', orange: '#fce5cd', amber: '#fff2cc', emerald: '#d9ead3', blue: '#cfe2f3', violet: '#d9d2e9', gray: '#e5e7eb',
};
const CLASSIC_COLORS = ['#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#cfe2f3', '#d9d2e9', '#e5e7eb'];

const hslToHex = (h: number, s: number, l: number) => {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
};
const PALETTE_HUES = [0, 25, 45, 120, 170, 205, 235, 275, 320];
const PALETTE_LIGHTNESS = [92, 84, 74, 62, 50];
const PALETTE_GRID = PALETTE_LIGHTNESS.flatMap((l) => PALETTE_HUES.map((h) => hslToHex(h, 75, l)));
const GRAY_COLORS = ['#ffffff', '#f3f4f6', '#e5e7eb', '#d1d5db', '#9ca3af', '#6b7280', '#4b5563', '#374151', '#111827'];

const resolveColor = (value?: string | null): string =>
  !value ? 'transparent' : value.startsWith('#') ? value : LEGACY_COLORS[value] ?? 'transparent';

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const isValidHex = (v: string) => HEX_RE.test(v.trim());
const normalizeHex = (v: string) => {
  let h = v.trim().replace('#', '').toLowerCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h}`;
};

// White text on dark backgrounds so the content stays readable.
const contrastText = (hex: string): string | undefined => {
  if (!hex.startsWith('#') || hex.length < 7) return undefined;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55 ? '#ffffff' : undefined;
};

const RECENT_KEY = 'selecom_ws_recent_colors';
const loadRecents = (): string[] => {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; }
};
const saveRecent = (hex: string): string[] => {
  const next = [hex, ...loadRecents().filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(0, 10);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
};

type CellType = 'text' | 'number' | 'date' | 'status';
// Borders drawn around a cell (top, right, bottom, left).
type Borders = { t?: boolean; r?: boolean; b?: boolean; l?: boolean };
type CellStyle = {
  b?: boolean; i?: boolean; u?: boolean; up?: boolean; a?: 'left' | 'center' | 'right'; t?: CellType;
  fs?: number; // font size in px (12 by default)
  rs?: number; cs?: number; // merged cell: how many rows / columns it covers. Stored only on its top-left cell.
  bd?: Borders;
};
type BorderMode = 'all' | 'outside' | 'top' | 'bottom' | 'left' | 'right' | 'none';
const FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24];
const DEFAULT_FONT = 12;
const BORDER_CSS = '2px solid #1f2937';
const BORDER_OPTIONS: { mode: BorderMode; label: string }[] = [
  { mode: 'all', label: 'Todos los bordes' },
  { mode: 'outside', label: 'Borde exterior' },
  { mode: 'top', label: 'Borde superior' },
  { mode: 'bottom', label: 'Borde inferior' },
  { mode: 'left', label: 'Borde izquierdo' },
  { mode: 'right', label: 'Borde derecho' },
  { mode: 'none', label: 'Sin bordes' },
];
type MergeMode = 'all' | 'rows' | 'cols' | 'split';
const BORDER_SHORT: Record<BorderMode, string> = { all: 'Todos', outside: 'Exterior', top: 'Arriba', bottom: 'Abajo', left: 'Izquierda', right: 'Derecha', none: 'Ninguno' };
const borderStyle = (bd?: Borders): CSSProperties => ({
  ...(bd?.t ? { borderTop: BORDER_CSS } : null),
  ...(bd?.r ? { borderRight: BORDER_CSS } : null),
  ...(bd?.b ? { borderBottom: BORDER_CSS } : null),
  ...(bd?.l ? { borderLeft: BORDER_CSS } : null),
});
type Sel = { r1: number; r2: number; c1: number; c2: number };

const colLetter = (index: number) => {
  let s = '';
  let n = index;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
};

// ---------------------------------------------------------------------------
// Safe HTML for notes: only basic formatting survives. Anything else (scripts,
// images with handlers, links, iframes, unknown attributes) is stripped, both
// when saving and when loading, so a shared note can never run code in
// someone else's browser.
// ---------------------------------------------------------------------------
const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P', 'SPAN', 'FONT']);
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE']);
const ALLOWED_STYLE_PROPS = new Set(['font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align', 'background-color']);

function sanitizeHtml(dirty: string): string {
  const doc = new DOMParser().parseFromString(dirty, 'text/html');
  const clean = (parent: Node) => {
    Array.from(parent.childNodes).forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) return;
      if (child.nodeType !== Node.ELEMENT_NODE) { parent.removeChild(child); return; }
      const el = child as HTMLElement;
      if (DROP_WITH_CONTENT.has(el.tagName)) { parent.removeChild(el); return; }
      if (!ALLOWED_TAGS.has(el.tagName)) {
        clean(el);
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
        return;
      }
      const style = el.getAttribute('style');
      Array.from(el.attributes).forEach((a) => el.removeAttribute(a.name));
      if (style) {
        const kept = style
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)
          .filter((decl) => {
            const idx = decl.indexOf(':');
            if (idx < 0) return false;
            const prop = decl.slice(0, idx).trim().toLowerCase();
            const value = decl.slice(idx + 1).toLowerCase();
            return ALLOWED_STYLE_PROPS.has(prop) && !/url\(|expression|javascript|@import/.test(value);
          });
        if (kept.length) el.setAttribute('style', kept.join('; '));
      }
      clean(el);
    });
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

// Notes saved as plain text (before formatting existed): escape and keep line breaks so they look identical.
const toEditorHtml = (raw: string): string =>
  /<[a-z][\s\S]*>/i.test(raw)
    ? sanitizeHtml(raw)
    : raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');

// ---------------------------------------------------------------------------
// Shared formatting toolbar (used by the note editor and by the table editor)
// ---------------------------------------------------------------------------
type ToolbarState = { b?: boolean; i?: boolean; u?: boolean; up?: boolean; a?: string | null };

// True on phones (narrow screens). The editor uses it to switch to a touch-friendly layout.
function useIsMobile(): boolean {
  const query = '(max-width: 639px)';
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}

// A menu that opens under its button on a computer and as a sheet from the bottom of the screen on a phone,
// so it can never be cut off by the edge of the screen.
function ToolbarPanel({
  anchor, onClose, title, width = 220, children,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  title?: string;
  width?: number;
  children: ReactNode;
}) {
  const phone = typeof window !== 'undefined' && window.innerWidth < 640;
  if (phone) {
    return (
      <>
        <div className="fixed inset-0 z-[65] bg-black/40" onClick={onClose} />
        <div
          className="fixed inset-x-0 bottom-0 z-[66] bg-white rounded-t-2xl shadow-2xl px-4 pt-3 overflow-y-auto"
          style={{ maxHeight: '75vh', paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold text-ink-900">{title}</span>
            <button type="button" onClick={onClose} className="h-9 w-9 -mr-2 rounded-md hover:bg-ink-100 flex items-center justify-center text-ink-500" aria-label="Cerrar">
              <X size={18} />
            </button>
          </div>
          {children}
        </div>
      </>
    );
  }
  const rect = anchor?.getBoundingClientRect();
  const left = rect ? Math.min(Math.max(8, rect.left), window.innerWidth - width - 8) : 8;
  const top = rect ? rect.bottom + 4 : 60;
  return (
    <>
      <div className="fixed inset-0 z-[65]" onClick={onClose} />
      <div
        className="fixed z-[66] bg-white border border-ink-200 rounded-xl shadow-pop p-2 overflow-y-auto"
        style={{ top, left, width, maxHeight: `calc(100vh - ${top + 12}px)` }}
      >
        {children}
      </div>
    </>
  );
}

// Small drawing of a cell with the chosen sides in bold, so the border options can be picked by looking.
function BorderGlyph({ mode }: { mode: BorderMode }) {
  const on = (side: 't' | 'r' | 'b' | 'l') =>
    mode === 'all' || mode === 'outside' ||
    (mode === 'top' && side === 't') || (mode === 'bottom' && side === 'b') ||
    (mode === 'left' && side === 'l') || (mode === 'right' && side === 'r');
  const line = (x1: number, y1: number, x2: number, y2: number, active: boolean) => (
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={active ? '#111827' : '#cbd5e1'} strokeWidth={active ? 2.4 : 1} strokeLinecap="round" strokeDasharray={active ? undefined : '1.5 2.5'} />
  );
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      {mode === 'all' && <path d="M13 4v18M4 13h18" stroke="#111827" strokeWidth="1.2" strokeLinecap="round" />}
      {line(4, 4, 22, 4, on('t'))}
      {line(22, 4, 22, 22, on('r'))}
      {line(4, 22, 22, 22, on('b'))}
      {line(4, 4, 4, 22, on('l'))}
    </svg>
  );
}

function RangeIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="1.5" strokeDasharray="2.2 2" />
      <circle cx="2.5" cy="2.5" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="13.5" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function DotsIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" />
    </svg>
  );
}

const MERGE_ITEMS: { mode: MergeMode; label: string; hint: string }[] = [
  { mode: 'all', label: 'Combinar y centrar', hint: 'Une todo lo seleccionado en una sola celda' },
  { mode: 'rows', label: 'Combinar cada fila', hint: 'Une las celdas de cada fila, hacia el lado' },
  { mode: 'cols', label: 'Combinar cada columna', hint: 'Une las celdas de cada columna, hacia abajo' },
  { mode: 'split', label: 'Separar celdas', hint: 'Deshace las celdas combinadas de la selección' },
];

function MergeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
      <path d="M1.5 8h3.5M14.5 8H11M5 8l1.6-1.6M5 8l1.6 1.6M11 8L9.4 6.4M11 8L9.4 9.6" />
    </svg>
  );
}

function FormatToolbar({
  state, disabled, onBold, onItalic, onUnderline, onAlign, onUpper, onColor, onColorOpen, currentColor, typeValue, onType,
  fontSize, onFontSize, onMerge, mergeActive, onBorder, multiSelect, onToggleMulti,
}: {
  state: ToolbarState;
  disabled?: boolean;
  onBold: () => void;
  onItalic: () => void;
  onUnderline: () => void;
  onAlign: (a: 'left' | 'center' | 'right') => void;
  onUpper: () => void;
  onColor: (value: string) => void; // 'none' or a hex like '#f4cccc'
  onColorOpen?: () => void;
  currentColor?: string | null;
  typeValue?: string | null;
  onType?: (t: CellType) => void;
  fontSize?: number | null;
  onFontSize?: (n: number) => void;
  onMerge?: (mode: MergeMode) => void;
  mergeActive?: boolean;
  onBorder?: (mode: BorderMode) => void;
  multiSelect?: boolean;
  onToggleMulti?: () => void;
}) {
  const mobile = useIsMobile();
  const [panel, setPanel] = useState<null | 'color' | 'size' | 'border' | 'merge' | 'type'>(null);
  const [hexInput, setHexInput] = useState('');
  const [recents, setRecents] = useState<string[]>([]);
  const colorRef = useRef<HTMLButtonElement>(null);
  const sizeRef = useRef<HTMLButtonElement>(null);
  const borderRef = useRef<HTMLButtonElement>(null);
  const mergeRef = useRef<HTMLButtonElement>(null);
  const typeRef = useRef<HTMLButtonElement>(null);

  // On a phone the buttons are bigger (easy to touch) and sit in ONE row that scrolls sideways.
  const dis = disabled ? 'opacity-40 pointer-events-none' : '';
  const base = mobile ? 'h-10 min-w-[40px] px-2' : 'h-7 min-w-[28px] px-1.5';
  const btn = (active?: boolean) =>
    cn(base, 'rounded-md flex items-center justify-center gap-1 text-sm transition shrink-0', active ? 'bg-primary-100 text-primary-700' : 'text-ink-600 hover:bg-ink-100');
  const divider = <span className="w-px h-5 bg-ink-200 mx-0.5 shrink-0" />;
  const noFocusLoss = { onMouseDown: (e: ReactMouseEvent) => e.preventDefault() };
  const toggle = (p: 'color' | 'size' | 'border' | 'merge' | 'type') => () => setPanel((cur) => (cur === p ? null : p));

  const openColor = () => {
    if (panel !== 'color') {
      onColorOpen?.();
      setHexInput(currentColor ?? '');
      setRecents(loadRecents());
    }
    toggle('color')();
  };
  const pick = (value: string) => {
    onColor(value);
    if (value !== 'none') setRecents(saveRecent(value));
    setPanel(null);
  };
  const swatch = (hex: string) => (
    <button
      key={hex}
      type="button"
      {...noFocusLoss}
      onClick={() => pick(hex)}
      className="h-9 sm:h-6 rounded-md border border-ink-200 hover:scale-110 transition"
      style={{ backgroundColor: hex }}
      title={hex}
    />
  );
  const sectionLabel = (text: string) => <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400 mt-2.5 mb-1">{text}</p>;
  const listItem = 'w-full text-left px-3 rounded-lg hover:bg-ink-50 flex items-center gap-3';

  return (
    <div
      className={cn(
        'flex items-center gap-0.5 border border-ink-200 rounded-lg p-0.5 relative bg-white',
        mobile ? 'flex-nowrap overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : 'flex-wrap',
      )}
    >
      {onToggleMulti && (
        <>
          <button
            type="button"
            {...noFocusLoss}
            onClick={onToggleMulti}
            className={btn(multiSelect)}
            title="Seleccionar varias celdas: toca la primera y luego la última"
          >
            <RangeIcon /> <span className="text-[11px] font-semibold">Varias</span>
          </button>
          {divider}
        </>
      )}

      <button type="button" {...noFocusLoss} onClick={onBold} className={cn(btn(state.b), 'font-bold', dis)} title="Negrita">B</button>
      <button type="button" {...noFocusLoss} onClick={onItalic} className={cn(btn(state.i), 'italic font-serif', dis)} title="Cursiva">I</button>
      <button type="button" {...noFocusLoss} onClick={onUnderline} className={cn(btn(state.u), 'underline', dis)} title="Subrayado">U</button>
      {divider}
      <button type="button" {...noFocusLoss} onClick={() => onAlign('left')} className={cn(btn(state.a === 'left'), dis)} title="Alinear a la izquierda"><AlignLeft size={16} /></button>
      <button type="button" {...noFocusLoss} onClick={() => onAlign('center')} className={cn(btn(state.a === 'center'), dis)} title="Centrar"><AlignCenter size={16} /></button>
      <button type="button" {...noFocusLoss} onClick={() => onAlign('right')} className={cn(btn(state.a === 'right'), dis)} title="Alinear a la derecha"><AlignRight size={16} /></button>
      {divider}
      <button type="button" {...noFocusLoss} onClick={onUpper} className={cn(btn(state.up), 'text-[11px] font-semibold', dis)} title="Mayúsculas">AA</button>

      <button ref={colorRef} type="button" {...noFocusLoss} onClick={openColor} className={cn(btn(panel === 'color'), dis)} title="Color de resaltado"><Palette size={16} /></button>
      {panel === 'color' && (
        <ToolbarPanel anchor={colorRef.current} title="Color de resaltado" width={272} onClose={() => setPanel(null)}>
          <div className="p-1">
            <button
              type="button"
              {...noFocusLoss}
              onClick={() => pick('none')}
              className="w-full h-10 sm:h-7 rounded-md border border-ink-200 text-sm sm:text-xs text-ink-600 hover:bg-ink-50 flex items-center justify-center gap-1.5"
            >
              <X size={12} /> Sin color
            </button>
            {recents.length > 0 && (<>{sectionLabel('Recientes')}<div className="grid grid-cols-9 gap-1">{recents.map(swatch)}</div></>)}
            {sectionLabel('Clásicos')}
            <div className="grid grid-cols-9 gap-1">{CLASSIC_COLORS.map(swatch)}</div>
            {sectionLabel('Paleta')}
            <div className="grid grid-cols-9 gap-1">{PALETTE_GRID.map(swatch)}</div>
            {sectionLabel('Grises')}
            <div className="grid grid-cols-9 gap-1">{GRAY_COLORS.map(swatch)}</div>
            {sectionLabel('Personalizado')}
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={isValidHex(hexInput) ? normalizeHex(hexInput) : '#ffffff'}
                onChange={(e) => setHexInput(e.target.value)}
                className="h-10 sm:h-8 w-12 sm:w-10 p-0 border border-ink-200 rounded cursor-pointer bg-white"
                title="Elegir un color exacto"
              />
              <input className="input h-10 sm:h-8 text-sm sm:text-xs flex-1 font-mono" value={hexInput} onChange={(e) => setHexInput(e.target.value)} placeholder="#f4cccc" maxLength={7} />
              <button type="button" className="btn-primary h-10 sm:h-8 text-xs" disabled={!isValidHex(hexInput)} onClick={() => pick(normalizeHex(hexInput))}>Usar</button>
            </div>
            {currentColor && (
              <p className="text-[11px] text-ink-400 mt-1.5">
                Color de la selección:{' '}
                <button type="button" className="font-mono underline" onClick={() => setHexInput(currentColor)}>{currentColor}</button>
              </p>
            )}
          </div>
        </ToolbarPanel>
      )}

      {onFontSize && (
        <>
          <button ref={sizeRef} type="button" {...noFocusLoss} onClick={toggle('size')} className={cn(btn(panel === 'size'), 'text-[11px] font-medium', dis)} title="Tamaño de letra">
            <span className="text-[13px] leading-none font-semibold">A</span> {fontSize ?? '—'}
          </button>
          {panel === 'size' && (
            <ToolbarPanel anchor={sizeRef.current} title="Tamaño de letra" width={170} onClose={() => setPanel(null)}>
              <div className="grid grid-cols-4 sm:grid-cols-2 gap-1.5">
                {FONT_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    {...noFocusLoss}
                    onClick={() => { onFontSize(n); setPanel(null); }}
                    className={cn('h-11 sm:h-8 rounded-lg border text-sm hover:bg-ink-50', fontSize === n ? 'border-primary-500 bg-primary-50 text-primary-700 font-semibold' : 'border-ink-200 text-ink-700')}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </ToolbarPanel>
          )}
        </>
      )}

      {onBorder && (
        <>
          <button ref={borderRef} type="button" {...noFocusLoss} onClick={toggle('border')} className={cn(btn(panel === 'border'), dis)} title="Bordes"><Square size={16} /></button>
          {panel === 'border' && (
            <ToolbarPanel anchor={borderRef.current} title="Bordes" width={236} onClose={() => setPanel(null)}>
              <div className="grid grid-cols-4 sm:grid-cols-3 gap-2">
                {BORDER_OPTIONS.map((o) => (
                  <button
                    key={o.mode}
                    type="button"
                    {...noFocusLoss}
                    onClick={() => { onBorder(o.mode); setPanel(null); }}
                    className="rounded-lg border border-ink-200 hover:bg-ink-50 hover:border-primary-400 py-2 flex flex-col items-center gap-1"
                  >
                    <BorderGlyph mode={o.mode} />
                    <span className="text-[11px] text-ink-700">{BORDER_SHORT[o.mode]}</span>
                  </button>
                ))}
              </div>
            </ToolbarPanel>
          )}
        </>
      )}

      {onMerge && (
        <>
          <button ref={mergeRef} type="button" {...noFocusLoss} onClick={toggle('merge')} className={cn(btn(panel === 'merge' || mergeActive), dis)} title="Combinar celdas">
            <MergeIcon size={16} />
          </button>
          {panel === 'merge' && (
            <ToolbarPanel anchor={mergeRef.current} title="Combinar celdas" width={280} onClose={() => setPanel(null)}>
              <div className="space-y-1">
                {MERGE_ITEMS.map((m) => (
                  <button
                    key={m.mode}
                    type="button"
                    {...noFocusLoss}
                    onClick={() => { onMerge(m.mode); setPanel(null); }}
                    className={cn(listItem, 'py-2.5 sm:py-2 flex-col !items-start gap-0', m.mode === 'split' && mergeActive && 'bg-primary-50')}
                  >
                    <span className="text-sm font-medium text-ink-900">{m.label}</span>
                    <span className="text-[11px] text-ink-500">{m.hint}</span>
                  </button>
                ))}
              </div>
            </ToolbarPanel>
          )}
        </>
      )}

      {onType && (
        <>
          {divider}
          <button ref={typeRef} type="button" {...noFocusLoss} onClick={toggle('type')} className={cn(btn(panel === 'type'), 'text-[11px] font-medium', dis)} title="Tipo de dato de la celda">
            <Type size={14} /> {typeValue ? CELL_TYPE_LABELS[typeValue] : 'Tipo'}
          </button>
          {panel === 'type' && (
            <ToolbarPanel anchor={typeRef.current} title="Tipo de dato" width={170} onClose={() => setPanel(null)}>
              <div className="space-y-1">
                {(Object.entries(CELL_TYPE_LABELS) as [CellType, string][]).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    {...noFocusLoss}
                    onClick={() => { onType(val); setPanel(null); }}
                    className={cn(listItem, 'h-11 sm:h-8 text-sm sm:text-xs', typeValue === val && 'font-semibold text-primary-700 bg-primary-50')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </ToolbarPanel>
          )}
        </>
      )}
    </div>
  );
}

export function WorkspacePage() {
  const { profile } = useAuth();
  const [docs, setDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [peopleMap, setPeopleMap] = useState<Map<string, any>>(new Map());
  const [myPermissions, setMyPermissions] = useState<Map<string, 'view' | 'edit' | 'owner'>>(new Map());
  const [openDoc, setOpenDoc] = useState<any | null>(null);
  const [creating, setCreating] = useState<'note' | 'table' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'note' | 'table'>('all');
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'shared'>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived'>('active');
  const [sortBy, setSortBy] = useState<'recent' | 'oldest' | 'az' | 'za'>('recent');

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const fetchDocs = async () => {
    if (!profile) return;
    setLoading(true);
    const { data } = await supabase.from('shared_documents').select('*').order('updated_at', { ascending: false });
    const rows = data ?? [];

    const ids = Array.from(new Set([...rows.map((d: any) => d.created_by), ...rows.map((d: any) => d.updated_by)].filter(Boolean)));
    let pm = new Map<string, any>();
    if (ids.length > 0) {
      const { data: profs } = await supabase.from('profiles').select('id, full_name, initials, avatar_color').in('id', ids);
      pm = new Map((profs ?? []).map((p: any) => [p.id, p]));
    }
    setPeopleMap(pm);

    const { data: shares } = await supabase.from('shared_document_users').select('document_id, permission').eq('user_id', profile.id);
    const permMap = new Map<string, 'view' | 'edit' | 'owner'>();
    rows.forEach((d: any) => { if (d.created_by === profile.id) permMap.set(d.id, 'owner'); });
    (shares ?? []).forEach((s: any) => { if (!permMap.has(s.document_id)) permMap.set(s.document_id, s.permission); });
    setMyPermissions(permMap);

    setDocs(rows);
    setLoading(false);
  };

  useEffect(() => { fetchDocs(); }, [profile?.id]);

  const deleteDoc = async (doc: any) => {
    if (!confirm(`¿Eliminar "${doc.title}"? Esta acción no se puede deshacer, y también se borra para quien lo tenga compartido.`)) return;
    const { error } = await supabase.from('shared_documents').delete().eq('id', doc.id);
    if (error) { alert(`No se pudo eliminar: ${error.message}`); return; }
    notify('Documento eliminado.');
    fetchDocs();
  };

  const archiveDoc = async (doc: any) => {
    if (!profile) return;
    const { error } = await supabase.from('shared_documents').update({
      status: 'archived', archived_at: new Date().toISOString(), archived_by: profile.id,
    }).eq('id', doc.id);
    if (error) { alert(`No se pudo archivar: ${error.message}`); return; }
    await supabase.from('audit_logs').insert({
      actor_name: profile.full_name, action: 'workspace document archived', target: doc.title,
      detail: `${TYPE_LABELS[doc.type]} archivado`, document_id: doc.id,
    });
    notify('Documento archivado.');
    fetchDocs();
  };

  const restoreDoc = async (doc: any) => {
    if (!profile) return;
    const { error } = await supabase.from('shared_documents').update({
      status: 'active', archived_at: null, archived_by: null,
    }).eq('id', doc.id);
    if (error) { alert(`No se pudo restaurar: ${error.message}`); return; }
    await supabase.from('audit_logs').insert({
      actor_name: profile.full_name, action: 'workspace document restored', target: doc.title,
      detail: `${TYPE_LABELS[doc.type]} restaurado`, document_id: doc.id,
    });
    notify('Documento restaurado.');
    fetchDocs();
  };

  const duplicateDoc = async (doc: any) => {
    if (!profile) return;
    const newId = crypto.randomUUID();
    const newTitle = `${doc.title} - Copia`;
    const { error } = await supabase.from('shared_documents').insert({ id: newId, title: newTitle, type: doc.type, updated_by: profile.id });
    if (error) { alert(`No se pudo duplicar: ${error.message}`); return; }

    if (doc.type === 'note') {
      const { data: orig } = await supabase.from('note_contents').select('content').eq('document_id', doc.id).single();
      await supabase.from('note_contents').insert({ document_id: newId, content: orig?.content ?? '' });
    } else {
      const [{ data: cols }, { data: rws }] = await Promise.all([
        supabase.from('table_columns').select('*').eq('document_id', doc.id).order('position'),
        supabase.from('table_rows').select('*').eq('document_id', doc.id).order('position'),
      ]);
      const colIdMap = new Map<string, string>();
      for (const col of cols ?? []) {
        const { data: newCol } = await supabase.from('table_columns').insert({
          document_id: newId, name: col.name, position: col.position, data_type: col.data_type ?? 'text',
          color: col.color ?? null, style: col.style ?? null,
        }).select().single();
        if (newCol) colIdMap.set(col.id, newCol.id);
      }
      const rowIdMap = new Map<string, string>();
      for (const row of rws ?? []) {
        const { data: newRow } = await supabase.from('table_rows').insert({ document_id: newId, position: row.position }).select().single();
        if (newRow) rowIdMap.set(row.id, newRow.id);
      }
      const origRowIds = (rws ?? []).map((r: any) => r.id);
      if (origRowIds.length > 0) {
        const { data: cls } = await supabase.from('table_cells').select('*').in('row_id', origRowIds);
        const newCells = (cls ?? [])
          .map((c: any) => ({ row_id: rowIdMap.get(c.row_id), column_id: colIdMap.get(c.column_id), value: c.value, color: c.color ?? null, style: c.style ?? null }))
          .filter((c: any) => c.row_id && c.column_id);
        if (newCells.length > 0) await supabase.from('table_cells').insert(newCells);
      }
    }

    await supabase.from('audit_logs').insert({
      actor_name: profile.full_name, action: 'workspace document duplicated', target: newTitle,
      detail: `Copia de "${doc.title}"`, document_id: newId,
    });

    notify('Documento duplicado.');
    fetchDocs();
  };

  const createDoc = async (type: 'note' | 'table') => {
    if (!profile) return;
    setCreating(type);
    const title = type === 'note' ? 'Nuevo bloc' : 'Nueva tabla';
    const newId = crypto.randomUUID();
    const { error } = await supabase
      .from('shared_documents')
      .insert({ id: newId, title, type, updated_by: profile.id });
    if (error) {
      console.error('Error al crear el documento:', error);
      alert(`No se pudo crear: ${error.message}`);
      setCreating(null);
      return;
    }
    const nowIso = new Date().toISOString();
    const doc = { id: newId, title, type, created_by: profile.id, updated_by: profile.id, created_at: nowIso, updated_at: nowIso, status: 'active' };

    if (type === 'note') {
      await supabase.from('note_contents').insert({ document_id: doc.id, content: '' });
    } else {
      // New tables start as a small grid (4 columns x 5 rows) so they feel like a sheet.
      const { data: cols } = await supabase
        .from('table_columns')
        .insert(['Columna 1', 'Columna 2', 'Columna 3', 'Columna 4'].map((name, i) => ({ document_id: doc.id, name, position: i, data_type: 'text' })))
        .select();
      const { data: rws } = await supabase
        .from('table_rows')
        .insert(Array.from({ length: 5 }, (_, i) => ({ document_id: doc.id, position: i })))
        .select();
      if (cols && rws) {
        await supabase.from('table_cells').insert(rws.flatMap((r: any) => cols.map((c: any) => ({ row_id: r.id, column_id: c.id, value: '' }))));
      }
    }

    await logActivity({ actorName: profile.full_name, action: 'workspace document created', target: 'document', detail: `${title} (${TYPE_LABELS[type]})` });

    setCreating(null);
    notify(type === 'note' ? 'Bloc creado correctamente.' : 'Tabla creada correctamente.');
    setOpenDoc(doc);
    fetchDocs();
  };

  if (!profile) return null;

  const visibleDocs = docs
    .filter((d) => (d.status ?? 'active') === statusFilter)
    .filter((d) => typeFilter === 'all' || d.type === typeFilter)
    .filter((d) => {
      const perm = myPermissions.get(d.id);
      if (ownerFilter === 'mine') return perm === 'owner';
      if (ownerFilter === 'shared') return perm && perm !== 'owner';
      return true;
    })
    .filter((d) => !searchQuery || d.title.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => {
      if (sortBy === 'recent') return b.updated_at.localeCompare(a.updated_at);
      if (sortBy === 'oldest') return a.updated_at.localeCompare(b.updated_at);
      if (sortBy === 'az') return a.title.localeCompare(b.title);
      return b.title.localeCompare(a.title);
    });

  return (
    <div>
      {toast && (
        <div className="fixed top-4 right-4 z-[80] bg-emerald-600 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 animate-fade-in max-w-sm">
          <CheckCircle2 size={16} className="shrink-0" /> {toast}
        </div>
      )}

      <PageHeader
        title="Espacio de Trabajo"
        subtitle="Blocs y tablas compartidas entre el equipo — reemplaza las notas en papel"
        breadcrumbs={['Inicio', 'Espacio de Trabajo']}
        actions={
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => createDoc('note')} disabled={!!creating}>
              <FileText size={15} /> {creating === 'note' ? 'Creando…' : 'Nuevo Bloc'}
            </button>
            <button className="btn-primary" onClick={() => createDoc('table')} disabled={!!creating}>
              <TableIcon size={15} /> {creating === 'table' ? 'Creando…' : 'Nueva Tabla'}
            </button>
          </div>
        }
      />

      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              className="input h-9 pl-8"
              placeholder="Buscar por título…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="input h-9 w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)}>
            <option value="all">Todos los tipos</option>
            <option value="note">Bloc</option>
            <option value="table">Tabla</option>
          </select>
          <select className="input h-9 w-auto" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value as any)}>
            <option value="all">Mis espacios y compartidos</option>
            <option value="mine">Creados por mí</option>
            <option value="shared">Compartidos conmigo</option>
          </select>
          <select className="input h-9 w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
            <option value="recent">Más recientes</option>
            <option value="oldest">Más antiguos</option>
            <option value="az">Nombre A-Z</option>
            <option value="za">Nombre Z-A</option>
          </select>
          <div className="flex items-center gap-1.5 bg-ink-50 rounded-lg p-1 ml-auto">
            <button
              onClick={() => setStatusFilter('active')}
              className={cn('px-3 py-1.5 rounded-md text-xs font-semibold transition', statusFilter === 'active' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800')}
            >Activos</button>
            <button
              onClick={() => setStatusFilter('archived')}
              className={cn('px-3 py-1.5 rounded-md text-xs font-semibold transition', statusFilter === 'archived' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800')}
            >Archivados</button>
          </div>
        </div>
      </Card>

      {loading ? (
        <Card><div className="p-8 text-center text-sm text-ink-500">Cargando…</div></Card>
      ) : visibleDocs.length === 0 ? (
        <Card><div className="p-8 text-center text-sm text-ink-500">
          {statusFilter === 'archived' ? 'No hay documentos archivados.' : docs.length === 0 ? 'Aún no hay blocs ni tablas. Crea el primero arriba.' : 'Nada coincide con tu búsqueda o filtros.'}
        </div></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleDocs.map((d) => {
            const perm = myPermissions.get(d.id);
            const updater = peopleMap.get(d.updated_by);
            const owner = peopleMap.get(d.created_by);
            const isArchived = d.status === 'archived';
            return (
              <Card key={d.id}>
                <div className="flex items-start gap-3">
                  <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${d.type === 'note' ? 'bg-amber-50 text-amber-600' : 'bg-primary-50 text-primary-600'}`}>
                    {d.type === 'note' ? <FileText size={18} /> : <TableIcon size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-ink-900 truncate">{d.title}</div>
                    <div className="text-xs text-ink-500">{TYPE_LABELS[d.type]}{perm !== 'owner' && owner ? ` · de ${owner.full_name}` : ''}</div>
                  </div>
                  <Badge className={perm === 'owner' ? 'bg-primary-50 text-primary-700' : perm === 'edit' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-500'}>
                    {perm === 'owner' ? 'Tuyo' : perm === 'edit' ? 'Editar' : 'Ver'}
                  </Badge>
                </div>
                <div className="text-xs text-ink-500 mt-3 pt-3 border-t border-ink-100">
                  Última modificación: {new Date(d.updated_at).toLocaleString('es-PE')}
                  {updater && <div>por {updater.full_name}</div>}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 mt-3">
                  {perm === 'owner' && !isArchived && (
                    <button className="h-8 w-8 rounded-lg border border-ink-200 text-ink-500 hover:bg-ink-50 flex items-center justify-center" title="Archivar" onClick={() => archiveDoc(d)}>
                      <Archive size={13} />
                    </button>
                  )}
                  {perm === 'owner' && isArchived && (
                    <button className="h-8 w-8 rounded-lg border border-ink-200 text-ink-500 hover:bg-ink-50 flex items-center justify-center" title="Restaurar" onClick={() => restoreDoc(d)}>
                      <ArchiveRestore size={13} />
                    </button>
                  )}
                  {(perm === 'owner' || perm === 'edit' || perm === 'view') && (
                    <button className="h-8 w-8 rounded-lg border border-ink-200 text-ink-500 hover:bg-ink-50 flex items-center justify-center" title="Duplicar" onClick={() => duplicateDoc(d)}>
                      <Copy size={13} />
                    </button>
                  )}
                  {perm === 'owner' && (
                    <button
                      className="h-8 px-3 rounded-lg text-xs font-medium text-red-600 border border-red-200 hover:bg-red-50 flex items-center gap-1.5"
                      onClick={() => deleteDoc(d)}
                    >
                      <Trash2 size={13} /> Eliminar
                    </button>
                  )}
                  <button className="btn-primary h-8 text-xs" onClick={() => setOpenDoc(d)}>
                    Abrir
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {openDoc && openDoc.type === 'note' && (
        <NoteEditorModal doc={openDoc} myPermission={myPermissions.get(openDoc.id) ?? 'view'} owner={peopleMap.get(openDoc.created_by)} onClose={() => setOpenDoc(null)} onSaved={fetchDocs} notify={notify} />
      )}
      {openDoc && openDoc.type === 'table' && (
        <TableEditorModal doc={openDoc} myPermission={myPermissions.get(openDoc.id) ?? 'view'} owner={peopleMap.get(openDoc.created_by)} onClose={() => setOpenDoc(null)} onSaved={fetchDocs} notify={notify} />
      )}
    </div>
  );
}

function DocInfoLine({ doc, owner }: { doc: any; owner: any }) {
  return (
    <p className="text-xs text-ink-400 mb-3">
      {owner && <>Propietario: <span className="text-ink-600">{owner.full_name}</span> · </>}
      Creado: {new Date(doc.created_at).toLocaleDateString('es-PE')}
    </p>
  );
}

function ActivityPanel({ docId, startOpen = false }: { docId: string; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [entries, setEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from('audit_logs').select('*').eq('document_id', docId).order('created_at', { ascending: false }).limit(20);
    setEntries(data ?? []);
    setLoading(false);
  };

  useEffect(() => { if (startOpen) load(); }, []);

  return (
    <div className="mt-4 border-t border-ink-100 pt-3">
      <button className="text-xs font-medium text-ink-500 hover:text-ink-800 flex items-center gap-1.5" onClick={() => { const next = !open; setOpen(next); if (next) load(); }}>
        <History size={13} /> {open ? 'Ocultar actividad' : 'Ver actividad'}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-ink-400">Cargando…</p>
          ) : entries.length === 0 ? (
            <p className="text-xs text-ink-400">Sin actividad registrada todavía.</p>
          ) : (
            entries.map((e) => (
              <div key={e.id} className="text-xs text-ink-600">
                <span className="font-medium text-ink-800">{e.actor_name}</span> — {e.detail ?? e.action}
                <span className="text-ink-400"> · {new Date(e.created_at).toLocaleString('es-PE')}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Versión anterior": every time someone saves real changes, the state the
// document had just BEFORE that save is kept as a single backup (the previous
// one is replaced). Restoring loads it into the editor; nothing is final until
// the person presses Guardar.
// ---------------------------------------------------------------------------
type BackupInfo = { saved_at: string; saved_by: string | null };

const iconBtn = 'h-8 w-8 rounded-md hover:bg-ink-100 flex items-center justify-center text-ink-500 disabled:opacity-30 disabled:pointer-events-none';

function useBackupInfo(docId: string, canEdit: boolean) {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  useEffect(() => {
    if (!canEdit) return;
    (async () => {
      const { data } = await supabase.from('document_backups').select('saved_at, saved_by').eq('document_id', docId).maybeSingle();
      setInfo(data ?? null);
    })();
  }, [docId, canEdit]);
  return info;
}

async function fetchTableSnapshot(docId: string, title: string) {
  const [{ data: cols }, { data: rws }] = await Promise.all([
    supabase.from('table_columns').select('id, name, position, data_type, color, style').eq('document_id', docId).order('position'),
    supabase.from('table_rows').select('id, position').eq('document_id', docId).order('position'),
  ]);
  const rowIds = (rws ?? []).map((r: any) => r.id);
  const { data: cls } = rowIds.length > 0
    ? await supabase.from('table_cells').select('row_id, column_id, value, color, style').in('row_id', rowIds)
    : { data: [] as any[] };
  return { type: 'table', title, columns: cols ?? [], rows: rws ?? [], cells: cls ?? [] };
}

function NoteEditorModal({ doc, myPermission, owner, onClose, onSaved, notify }: { doc: any; myPermission: string; owner: any; onClose: () => void; onSaved: () => void; notify: (msg: string) => void }) {
  const { profile } = useAuth();
  const canEdit = myPermission === 'owner' || myPermission === 'edit';
  const [title, setTitle] = useState(doc.title);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [fmt, setFmt] = useState<ToolbarState>({});
  const contentRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const backupInfo = useBackupInfo(doc.id, canEdit);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('note_contents').select('content').eq('document_id', doc.id).single();
      const html = toEditorHtml(data?.content ?? '');
      setLoading(false);
      requestAnimationFrame(() => { if (contentRef.current) contentRef.current.innerHTML = html; });
    })();
  }, [doc.id]);

  const refreshFmt = () => {
    if (!canEdit) return;
    setFmt({
      b: document.queryCommandState('bold'),
      i: document.queryCommandState('italic'),
      u: document.queryCommandState('underline'),
      a: document.queryCommandState('justifyCenter') ? 'center' : document.queryCommandState('justifyRight') ? 'right' : 'left',
    });
  };

  const exec = (command: string, value?: string) => {
    if (!canEdit) return;
    contentRef.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(command, false, value);
    setDirty(true);
    refreshFmt();
  };

  // The color picker has its own text box, which would steal the text selection; remember it first.
  const rememberSelection = () => {
    const sel = window.getSelection();
    savedRangeRef.current = sel && sel.rangeCount > 0 && contentRef.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  };
  const applyHighlight = (value: string) => {
    const sel = window.getSelection();
    if (savedRangeRef.current && sel) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
    exec('hiliteColor', value === 'none' ? 'transparent' : value);
  };

  // Real conversion of the selected text to uppercase, keeping bold/italic/etc. untouched.
  const upperSelection = () => {
    const root = contentRef.current;
    const sel = window.getSelection();
    if (!canEdit || !root || !sel || sel.rangeCount === 0 || sel.isCollapsed || !root.contains(sel.anchorNode)) {
      notify('Selecciona primero el texto que quieres pasar a mayúsculas.');
      return;
    }
    const range = sel.getRangeAt(0);
    const { startContainer, startOffset, endContainer, endOffset } = range;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    while (node) {
      if (range.intersectsNode(node)) {
        const text = node.nodeValue ?? '';
        const from = node === startContainer ? startOffset : 0;
        const to = node === endContainer ? endOffset : text.length;
        node.nodeValue = text.slice(0, from) + text.slice(from, to).toUpperCase() + text.slice(to);
      }
      node = walker.nextNode();
    }
    setDirty(true);
    try {
      const restored = document.createRange();
      restored.setStart(startContainer, startOffset);
      restored.setEnd(endContainer, endOffset);
      sel.removeAllRanges();
      sel.addRange(restored);
    } catch { /* selection could not be restored; not critical */ }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(contentRef.current?.innerText ?? '');
      notify('Contenido copiado.');
    } catch {
      alert('No se pudo copiar. Tu navegador bloqueó el acceso al portapapeles.');
    }
  };

  const restoreBackup = async () => {
    const { data } = await supabase.from('document_backups').select('snapshot, saved_at').eq('document_id', doc.id).maybeSingle();
    if (!data?.snapshot || data.snapshot.type !== 'note') { notify('Aún no hay una versión anterior guardada de este bloc.'); return; }
    const when = new Date(data.saved_at).toLocaleString('es-PE');
    if (!confirm(`Se va a cargar la versión anterior (guardada el ${when}). Reemplaza lo que ves ahora; podrás revisarla y pulsar Guardar para confirmarla. ¿Continuar?`)) return;
    if (contentRef.current) contentRef.current.innerHTML = toEditorHtml(data.snapshot.content ?? '');
    if (data.snapshot.title) setTitle(data.snapshot.title);
    setDirty(true);
    notify('Versión anterior cargada. Revísala y pulsa Guardar para confirmar.');
  };

  const save = async () => {
    if (!profile) return;
    setSaving(true);

    if (dirty) {
      // Keep what is stored right now as the single "previous version" before overwriting it.
      const { data: current } = await supabase.from('note_contents').select('content').eq('document_id', doc.id).maybeSingle();
      await supabase.from('document_backups').upsert(
        { document_id: doc.id, snapshot: { type: 'note', title: doc.title, content: current?.content ?? '' }, saved_by: profile.id, saved_at: new Date().toISOString() },
        { onConflict: 'document_id' },
      );
    }

    const html = sanitizeHtml(contentRef.current?.innerHTML ?? '');
    await supabase.from('shared_documents').update({ title, updated_by: profile.id, updated_at: new Date().toISOString() }).eq('id', doc.id);
    await supabase.from('note_contents').update({ content: html }).eq('document_id', doc.id);
    await supabase.from('audit_logs').insert({ actor_name: profile.full_name, action: 'workspace document updated', target: title, detail: 'Bloc actualizado', document_id: doc.id });
    setSaving(false);
    notify('Documento actualizado.');
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-ink-900/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-1 gap-2">
          <input
            className="text-lg font-bold text-ink-900 border-none focus:outline-none flex-1 min-w-0"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setDirty(true); }}
            disabled={!canEdit}
          />
          <div className="flex items-center gap-1 shrink-0">
            {canEdit && (
              <>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => exec('undo')} className={iconBtn} title="Deshacer"><Undo2 size={16} /></button>
                <button
                  onClick={restoreBackup}
                  disabled={!backupInfo}
                  className={iconBtn}
                  title={backupInfo ? `Cargar la versión anterior (guardada el ${new Date(backupInfo.saved_at).toLocaleString('es-PE')})` : 'Aún no hay una versión anterior guardada'}
                >
                  <RotateCcw size={16} />
                </button>
              </>
            )}
            <button onClick={handleCopy} className={iconBtn} title="Copiar contenido"><ClipboardCopy size={16} /></button>
            <button onClick={() => setShareOpen(true)} className={iconBtn} title="Compartir"><Share2 size={16} /></button>
            <button onClick={onClose} className={iconBtn}><X size={16} /></button>
          </div>
        </div>
        <DocInfoLine doc={doc} owner={owner} />

        {loading ? (
          <div className="py-8 text-center text-sm text-ink-500">Cargando…</div>
        ) : (
          <>
            {canEdit && (
              <div className="mb-2 w-fit max-w-full">
                <FormatToolbar
                  state={fmt}
                  onBold={() => exec('bold')}
                  onItalic={() => exec('italic')}
                  onUnderline={() => exec('underline')}
                  onAlign={(a) => exec(a === 'left' ? 'justifyLeft' : a === 'center' ? 'justifyCenter' : 'justifyRight')}
                  onUpper={upperSelection}
                  onColor={applyHighlight}
                  onColorOpen={rememberSelection}
                />
              </div>
            )}
            <div
              ref={contentRef}
              contentEditable={canEdit}
              suppressContentEditableWarning
              onInput={() => setDirty(true)}
              onKeyUp={refreshFmt}
              onMouseUp={refreshFmt}
              onPaste={(e) => {
                // Always paste as plain text so no foreign formatting or markup gets in.
                e.preventDefault();
                document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
              }}
              className={cn('input w-full min-h-[260px] overflow-y-auto leading-relaxed', !canEdit && 'bg-ink-50 text-ink-700')}
              style={{ whiteSpace: 'pre-wrap', height: 'auto' }}
            />
          </>
        )}
        {!canEdit && <p className="text-xs text-ink-400 mt-2">Solo puedes ver este bloc — no tienes permiso de edición.</p>}
        <div className="flex gap-2 mt-5">
          <button className="btn-secondary flex-1" onClick={onClose}>{canEdit ? 'Cancelar' : 'Cerrar'}</button>
          {canEdit && <button className="btn-primary flex-1" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>}
        </div>
        <ActivityPanel docId={doc.id} />
      </div>
      {shareOpen && <ShareModal docId={doc.id} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

// Style/color keys: data cells use "<rowId>:<colId>", title cells use "h:<colId>".
const headerKey = (colId: string) => `h:${colId}`;
const isHeaderKey = (key: string) => key.startsWith('h:');

type TableSnap = {
  columns: any[];
  rows: any[];
  cells: Map<string, string>;
  cellColors: Map<string, string>;
  cellStyles: Map<string, CellStyle>;
};

function TableEditorModal({ doc, myPermission, owner, onClose, onSaved, notify }: { doc: any; myPermission: string; owner: any; onClose: () => void; onSaved: () => void; notify: (msg: string) => void }) {
  const { profile } = useAuth();
  const canEdit = myPermission === 'owner' || myPermission === 'edit';
  const [title, setTitle] = useState(doc.title);
  const [columns, setColumns] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [cells, setCells] = useState<Map<string, string>>(new Map());
  const [cellColors, setCellColors] = useState<Map<string, string>>(new Map());
  const [cellStyles, setCellStyles] = useState<Map<string, CellStyle>>(new Map());
  const [selection, setSelection] = useState<Sel | null>(null);
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null);
  const [multi, setMulti] = useState(false); // touch-friendly range selection (tap first cell, then last)
  const [multiPhase, setMultiPhase] = useState<'first' | 'second'>('first');
  const [moreOpen, setMoreOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const isMobile = useIsMobile();
  const [undoSnap, setUndoSnap] = useState<TableSnap | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const typingKey = useRef<string | null>(null);
  const backupInfo = useBackupInfo(doc.id, canEdit);

  const load = async () => {
    setLoading(true);
    const [{ data: cols }, { data: rws }] = await Promise.all([
      supabase.from('table_columns').select('*').eq('document_id', doc.id).order('position'),
      supabase.from('table_rows').select('*').eq('document_id', doc.id).order('position'),
    ]);
    setColumns((cols ?? []).map((c: any) => ({ ...c, data_type: c.data_type ?? 'text' })));
    setRows(rws ?? []);

    const valueMap = new Map<string, string>();
    const colorMap = new Map<string, string>();
    const styleMap = new Map<string, CellStyle>();
    (cols ?? []).forEach((c: any) => {
      if (c.color) colorMap.set(headerKey(c.id), c.color);
      if (c.style && typeof c.style === 'object') styleMap.set(headerKey(c.id), c.style);
    });
    const rowIds = (rws ?? []).map((r: any) => r.id);
    if (rowIds.length > 0) {
      const { data: cls } = await supabase.from('table_cells').select('*').in('row_id', rowIds);
      (cls ?? []).forEach((c: any) => {
        const key = `${c.row_id}:${c.column_id}`;
        valueMap.set(key, c.value ?? '');
        if (c.color) colorMap.set(key, c.color);
        if (c.style && typeof c.style === 'object') styleMap.set(key, c.style);
      });
    }
    setCells(valueMap);
    setCellColors(colorMap);
    setCellStyles(styleMap);
    setLoading(false);
  };

  useEffect(() => { load(); }, [doc.id]);

  // ---- undo: one step back (the state before the last action) ----
  const pushUndo = () => {
    setUndoSnap({ columns, rows, cells, cellColors, cellStyles });
    setDirty(true);
    typingKey.current = null;
  };
  // Typing in the same cell counts as a single step.
  const pushUndoTyping = (key: string) => {
    if (typingKey.current !== key) {
      setUndoSnap({ columns, rows, cells, cellColors, cellStyles });
      typingKey.current = key;
    }
    setDirty(true);
  };
  const undo = () => {
    if (!undoSnap) return;
    setColumns(undoSnap.columns);
    setRows(undoSnap.rows);
    setCells(undoSnap.cells);
    setCellColors(undoSnap.cellColors);
    setCellStyles(undoSnap.cellStyles);
    setUndoSnap(null);
    setSelection(null);
    typingKey.current = null;
  };

  // A cell's own type wins; otherwise it inherits the type its column had before (keeps old tables working).
  const effType = (key: string, col: any): CellType => (cellStyles.get(key)?.t ?? col.data_type ?? 'text') as CellType;

  // ---- merged cells: stored on the top-left cell as rs/cs; the cells it covers are simply not drawn ----
  const rowIndex = new Map<string, number>(rows.map((r, i): [string, number] => [r.id, i]));
  const colIndex = new Map<string, number>(columns.map((c, i): [string, number] => [c.id, i]));
  const merges: Sel[] = [];
  cellStyles.forEach((st, key) => {
    if ((st.rs ?? 1) <= 1 && (st.cs ?? 1) <= 1) return;
    if (isHeaderKey(key)) {
      // the titles row can only be merged sideways
      const hc = colIndex.get(key.slice(2));
      if (hc === undefined || (st.cs ?? 1) <= 1) return;
      merges.push({ r1: -1, c1: hc, r2: -1, c2: Math.min(columns.length - 1, hc + (st.cs ?? 1) - 1) });
      return;
    }
    const [rid, cid] = key.split(':');
    const r = rowIndex.get(rid);
    const c = colIndex.get(cid);
    if (r === undefined || c === undefined) return;
    merges.push({
      r1: r, c1: c,
      r2: Math.min(rows.length - 1, r + (st.rs ?? 1) - 1),
      c2: Math.min(columns.length - 1, c + (st.cs ?? 1) - 1),
    });
  });
  const mergeAt = (r: number, c: number): Sel | null =>
    merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) ?? null;
  const isCovered = (r: number, c: number) => {
    const m = mergeAt(r, c);
    return !!m && !(m.r1 === r && m.c1 === c);
  };
  const spanOf = (r: number, c: number) => {
    const m = mergeAt(r, c);
    return m && m.r1 === r && m.c1 === c ? { rs: m.r2 - m.r1 + 1, cs: m.c2 - m.c1 + 1 } : { rs: 1, cs: 1 };
  };
  // A selection never cuts a merged cell in half: it grows to include the whole merged cell.
  const expandForMerges = (s: Sel): Sel => {
    let cur = { ...s };
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of merges) {
        const overlaps = m.r1 <= cur.r2 && m.r2 >= cur.r1 && m.c1 <= cur.c2 && m.c2 >= cur.c1;
        const inside = m.r1 >= cur.r1 && m.r2 <= cur.r2 && m.c1 >= cur.c1 && m.c2 <= cur.c2;
        if (overlaps && !inside) {
          cur = { r1: Math.min(cur.r1, m.r1), r2: Math.max(cur.r2, m.r2), c1: Math.min(cur.c1, m.c1), c2: Math.max(cur.c2, m.c2) };
          changed = true;
        }
      }
    }
    return cur;
  };
  const select = (s: Sel) => setSelection(expandForMerges(s));
  // Style key of the cell that is actually drawn at (r, c): the top-left cell of a merge, or the cell itself. Row -1 = titles.
  const mergeKey = (m: Sel) => (m.r1 === -1 ? headerKey(columns[m.c1].id) : `${rows[m.r1].id}:${columns[m.c1].id}`);
  const anchorKeyAt = (r: number, c: number): string | null => {
    const col = columns[c];
    if (!col) return null;
    if (r !== -1 && !rows[r]) return null;
    const m = mergeAt(r, c);
    if (m) return mergeKey(m);
    return r === -1 ? headerKey(col.id) : `${rows[r].id}:${col.id}`;
  };
  // Rows grow when a bigger font needs the room.
  const rowMinHeight = (ri: number) => {
    let h = isMobile ? 44 : 36;
    columns.forEach((col) => {
      const fs = cellStyles.get(`${rows[ri].id}:${col.id}`)?.fs;
      if (fs) h = Math.max(h, Math.ceil(fs * 1.9));
    });
    return h;
  };

  // ---- selection (row -1 is the title row) ----
  const handleCellMouseDown = (e: ReactMouseEvent, ri: number, ci: number) => {
    if (!canEdit) return;
    if (multi) {
      // Touch-friendly range: tap the first cell, then tap the last one. (A phone has no Shift key.)
      e.preventDefault();
      if (multiPhase === 'second' && anchor) {
        select({ r1: Math.min(anchor.r, ri), r2: Math.max(anchor.r, ri), c1: Math.min(anchor.c, ci), c2: Math.max(anchor.c, ci) });
        setMultiPhase('first');
      } else {
        setAnchor({ r: ri, c: ci });
        select({ r1: ri, r2: ri, c1: ci, c2: ci });
        setMultiPhase('second');
      }
      return;
    }
    if (e.shiftKey && anchor) {
      e.preventDefault();
      select({ r1: Math.min(anchor.r, ri), r2: Math.max(anchor.r, ri), c1: Math.min(anchor.c, ci), c2: Math.max(anchor.c, ci) });
    } else {
      setAnchor({ r: ri, c: ci });
      select({ r1: ri, r2: ri, c1: ci, c2: ci });
    }
  };
  const handleCellFocus = (ri: number, ci: number) => {
    if (!canEdit || multi) return;
    setAnchor({ r: ri, c: ci });
    setSelection((prev) => (prev && prev.r1 === ri && prev.r2 === ri && prev.c1 === ci && prev.c2 === ci ? prev : { r1: ri, r2: ri, c1: ci, c2: ci }));
  };
  const selectRow = (ri: number) => {
    if (!canEdit || columns.length === 0) return;
    setAnchor({ r: ri, c: 0 });
    select({ r1: ri, r2: ri, c1: 0, c2: columns.length - 1 });
  };
  const selectColumn = (ci: number) => {
    if (!canEdit) return;
    setAnchor({ r: -1, c: ci });
    select({ r1: -1, r2: rows.length - 1, c1: ci, c2: ci });
  };

  const selectedInfo = (): { key: string; col: any; header: boolean }[] => {
    if (!selection) return [];
    const out: { key: string; col: any; header: boolean }[] = [];
    for (let r = selection.r1; r <= selection.r2; r++) {
      for (let c = selection.c1; c <= selection.c2; c++) {
        const col = columns[c];
        if (!col) continue;
        if (r === -1) { if (!isCovered(-1, c)) out.push({ key: headerKey(col.id), col, header: true }); }
        else if (rows[r] && !isCovered(r, c)) out.push({ key: `${rows[r].id}:${col.id}`, col, header: false });
      }
    }
    return out;
  };

  // ---- formatting applied to the selected cells ----
  const isFlagOn = (key: string, flag: 'b' | 'i' | 'u' | 'up'): boolean => {
    const v = cellStyles.get(key)?.[flag];
    if (flag === 'b' && isHeaderKey(key)) return v !== false; // titles are bold unless turned off
    return !!v;
  };
  const patchStyles = (fn: (cur: CellStyle, key: string) => CellStyle) => {
    const keys = selectedInfo().map((s) => s.key);
    if (keys.length === 0) return;
    pushUndo();
    setCellStyles((prev) => {
      const next = new Map(prev);
      keys.forEach((k) => {
        const updated = fn({ ...(next.get(k) ?? {}) }, k);
        if (Object.keys(updated).length > 0) next.set(k, updated); else next.delete(k);
      });
      return next;
    });
  };
  const toggleFlag = (flag: 'b' | 'i' | 'u' | 'up') => {
    const list = selectedInfo();
    if (list.length === 0) return;
    const allOn = list.every((s) => isFlagOn(s.key, flag));
    patchStyles((cur, key) => {
      if (allOn) {
        if (flag === 'b' && isHeaderKey(key)) cur.b = false; else delete cur[flag];
      } else {
        cur[flag] = true;
      }
      return cur;
    });
  };
  const setAlign = (a: 'left' | 'center' | 'right') => patchStyles((cur) => { cur.a = a; return cur; });
  const applyColor = (value: string) => {
    const keys = selectedInfo().map((s) => s.key);
    if (keys.length === 0) return;
    pushUndo();
    setCellColors((prev) => {
      const next = new Map(prev);
      keys.forEach((k) => { if (value === 'none') next.delete(k); else next.set(k, value); });
      return next;
    });
  };
  const applyType = (t: CellType) => {
    const keys = selectedInfo().filter((s) => !s.header).map((s) => s.key);
    if (keys.length === 0) { notify('El tipo se cambia en las celdas de datos, no en los títulos.'); return; }
    pushUndo();
    setCellStyles((prev) => {
      const next = new Map(prev);
      keys.forEach((k) => next.set(k, { ...(next.get(k) ?? {}), t }));
      return next;
    });
  };

  // ---- font size, merge, borders and the Enter key ----
  const applyFontSize = (n: number) => patchStyles((cur) => { if (n === DEFAULT_FONT) delete cur.fs; else cur.fs = n; return cur; });

  const toggleMerge = (mode: MergeMode) => {
    if (!selection) { notify('Primero elige las celdas. Toca «Varias» y luego la primera y la última celda.'); return; }
    const sel = expandForMerges(selection); // never cut a merged cell in half
    const hit = merges.filter((m) => m.r1 <= sel.r2 && m.r2 >= sel.r1 && m.c1 <= sel.c2 && m.c2 >= sel.c1);

    const clearSpan = (next: Map<any, any>, key: string) => {
      const cur = { ...(next.get(key) ?? {}) };
      delete cur.rs;
      delete cur.cs;
      if (Object.keys(cur).length > 0) next.set(key, cur); else next.delete(key);
    };

    if (mode === 'split') {
      // The merged cells go back to being single cells (their contents were never deleted).
      if (hit.length === 0) { notify('En lo que elegiste no hay celdas combinadas.'); return; }
      pushUndo();
      setCellStyles((prev) => {
        const next = new Map(prev);
        hit.forEach((m) => clearSpan(next, mergeKey(m)));
        return next;
      });
      return;
    }

    // What will be merged, as a list of areas. The titles row can only be merged sideways.
    const hasTitles = sel.r1 === -1;
    const dataFrom = Math.max(sel.r1, 0);
    const hasData = sel.r2 >= 0;
    const width = sel.c2 - sel.c1 + 1;
    const height = hasData ? sel.r2 - dataFrom + 1 : 0;
    const areas: Sel[] = [];

    if (mode === 'all') {
      if (hasData) {
        if (width * height < 2) { notify('Elige 2 o más celdas para combinarlas.'); return; }
        areas.push({ r1: dataFrom, r2: sel.r2, c1: sel.c1, c2: sel.c2 });
      } else if (width >= 2) {
        areas.push({ r1: -1, r2: -1, c1: sel.c1, c2: sel.c2 });
      }
    } else if (mode === 'rows') {
      if (width < 2) { notify('Para combinar cada fila elige 2 o más columnas.'); return; }
      for (let r = hasTitles ? -1 : dataFrom; r <= sel.r2; r++) areas.push({ r1: r, r2: r, c1: sel.c1, c2: sel.c2 });
    } else {
      if (height < 2) { notify('Para combinar cada columna elige 2 o más filas.'); return; }
      for (let c = sel.c1; c <= sel.c2; c++) areas.push({ r1: dataFrom, r2: sel.r2, c1: c, c2: c });
    }
    if (areas.length === 0) { notify('Elige 2 o más celdas para combinarlas.'); return; }

    pushUndo();
    setCellStyles((prev) => {
      const next = new Map(prev);
      hit.forEach((m) => clearSpan(next, mergeKey(m))); // merges already inside the selection are replaced
      areas.forEach((a) => {
        const key = a.r1 === -1 ? headerKey(columns[a.c1].id) : `${rows[a.r1].id}:${columns[a.c1].id}`;
        const cur = { ...(next.get(key) ?? {}) };
        const rs = a.r2 - a.r1 + 1;
        const cs = a.c2 - a.c1 + 1;
        if (rs > 1) cur.rs = rs; else delete cur.rs;
        if (cs > 1) cur.cs = cs; else delete cur.cs;
        cur.a = 'center'; // "merge and center"
        next.set(key, cur);
      });
      return next;
    });
    setSelection({ r1: areas[0].r1, r2: areas[0].r1, c1: areas[0].c1, c2: areas[0].c1 });
  };

  const applyBorder = (mode: BorderMode) => {
    if (!selection) return;
    // The cells really drawn inside the selection, with the area each one covers.
    const targets: { key: string; rect: Sel }[] = [];
    for (let r = selection.r1; r <= selection.r2; r++) {
      for (let c = selection.c1; c <= selection.c2; c++) {
        const col = columns[c];
        if (!col) continue;
        if (r === -1) {
          if (isCovered(-1, c)) continue;
          const sp = spanOf(-1, c);
          targets.push({ key: headerKey(col.id), rect: { r1: -1, c1: c, r2: -1, c2: c + sp.cs - 1 } });
        } else if (rows[r] && !isCovered(r, c)) {
          const sp = spanOf(r, c);
          targets.push({ key: `${rows[r].id}:${col.id}`, rect: { r1: r, c1: c, r2: r + sp.rs - 1, c2: c + sp.cs - 1 } });
        }
      }
    }
    if (targets.length === 0) return;

    // "No border" also clears the facing side of the cells just outside, because an edge belongs to both cells.
    const neighbours: { key: string; side: keyof Borders }[] = [];
    if (mode === 'none') {
      for (let r = selection.r1; r <= selection.r2; r++) {
        const left = anchorKeyAt(r, selection.c1 - 1);
        if (left) neighbours.push({ key: left, side: 'r' });
        const right = anchorKeyAt(r, selection.c2 + 1);
        if (right) neighbours.push({ key: right, side: 'l' });
      }
      for (let c = selection.c1; c <= selection.c2; c++) {
        const top = selection.r1 > -1 ? anchorKeyAt(selection.r1 - 1, c) : null;
        if (top) neighbours.push({ key: top, side: 'b' });
        const bottom = anchorKeyAt(selection.r2 + 1, c);
        if (bottom) neighbours.push({ key: bottom, side: 't' });
      }
    }

    pushUndo();
    setCellStyles((prev) => {
      const next = new Map(prev);
      const edit = (key: string, fn: (bd: Borders) => Borders) => {
        const cur = { ...(next.get(key) ?? {}) };
        const bd = fn({ ...(cur.bd ?? {}) });
        if (bd.t || bd.r || bd.b || bd.l) cur.bd = bd; else delete cur.bd;
        if (Object.keys(cur).length > 0) next.set(key, cur); else next.delete(key);
      };
      targets.forEach(({ key, rect }) => {
        const top = rect.r1 === selection.r1;
        const bottom = rect.r2 === selection.r2;
        const left = rect.c1 === selection.c1;
        const right = rect.c2 === selection.c2;
        edit(key, (bd) => {
          if (mode === 'none') return {};
          if (mode === 'all') return { t: true, r: true, b: true, l: true };
          if (mode === 'outside') return { ...bd, t: bd.t || top, b: bd.b || bottom, l: bd.l || left, r: bd.r || right };
          if (mode === 'top') return top ? { ...bd, t: true } : bd;
          if (mode === 'bottom') return bottom ? { ...bd, b: true } : bd;
          if (mode === 'left') return left ? { ...bd, l: true } : bd;
          return right ? { ...bd, r: true } : bd;
        });
      });
      neighbours.forEach(({ key, side }) => edit(key, (bd) => { const out = { ...bd }; delete out[side]; return out; }));
      return next;
    });
  };

  // Enter moves to the cell below (Shift+Enter: above), like a spreadsheet.
  const focusCell = (r: number, c: number) => {
    const m = mergeAt(r, c); // a merged cell is reached through its top-left cell
    const el = scrollBoxRef.current?.querySelector<HTMLElement>(`[data-cell="${m ? m.r1 : r}:${m ? m.c1 : c}"]`);
    if (!el) return;
    el.focus();
    try { (el as HTMLInputElement).select?.(); } catch { /* some input types cannot select their text */ }
  };
  const moveFocusVertical = (ri: number, ci: number, dir: 1 | -1) => {
    const m = mergeAt(ri, ci);
    const target = dir === 1 ? (m ? m.r2 : ri) + 1 : (m ? m.r1 : ri) - 1;
    if (target < -1) return;
    if (target >= rows.length) {
      // On the last row, Enter on a filled cell starts a new row, so typing a list never stops at the bottom.
      if (dir === 1 && ri >= 0) {
        const filled = (cells.get(`${rows[ri].id}:${columns[ci].id}`) ?? '').trim() !== '';
        if (filled) { pendingFocus.current = { r: rows.length, c: ci }; addRow(); }
      }
      return;
    }
    focusCell(target, ci);
  };
  const onCellKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>, ri: number, ci: number) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    moveFocusVertical(ri, ci, e.shiftKey ? -1 : 1);
  };

  const infos = selectedInfo();
  const flagOn = (f: 'b' | 'i' | 'u' | 'up') => infos.length > 0 && infos.every((s) => isFlagOn(s.key, f));
  const aligns = infos.map((s) => cellStyles.get(s.key)?.a ?? (!s.header && effType(s.key, s.col) === 'number' ? 'right' : 'left'));
  const alignState = aligns.length > 0 && aligns.every((a) => a === aligns[0]) ? aligns[0] : null;
  const dataTypes = infos.filter((s) => !s.header).map((s) => effType(s.key, s.col));
  const typeState = dataTypes.length > 0 && dataTypes.every((t) => t === dataTypes[0]) ? dataTypes[0] : null;
  const selColors = infos.map((s) => resolveColor(cellColors.get(s.key)));
  const currentColor = selColors.length > 0 && selColors.every((c) => c === selColors[0]) && selColors[0] !== 'transparent' ? selColors[0] : null;

  const fsList = infos.map((s) => cellStyles.get(s.key)?.fs ?? DEFAULT_FONT);
  const fontState = fsList.length > 0 && fsList.every((n) => n === fsList[0]) ? fsList[0] : null;
  const mergeActive = !!selection && merges.some((m) => m.r1 <= selection.r2 && m.r2 >= selection.r1 && m.c1 <= selection.c2 && m.c2 >= selection.c1);

  // ---- structure edits ----
  const setCell = (rowId: string, colId: string, value: string) => {
    pushUndoTyping(`${rowId}:${colId}`);
    setCells((prev) => new Map(prev).set(`${rowId}:${colId}`, value));
  };
  const addColumn = () => {
    pushUndo();
    pendingScroll.current = 'col';
    setColumns((prev) => [...prev, { id: `new-col-${Date.now()}`, name: `Columna ${prev.length + 1}`, position: prev.length, data_type: 'text', _new: true }]);
  };
  const addRow = () => {
    pushUndo();
    pendingScroll.current = 'row';
    setRows((prev) => [...prev, { id: `new-row-${Date.now()}`, position: prev.length, _new: true }]);
  };
  const renameColumn = (colId: string, name: string) => {
    pushUndoTyping(headerKey(colId));
    setColumns((prev) => prev.map((c) => (c.id === colId ? { ...c, name } : c)));
  };

  const deleteSelectedRows = () => {
    if (!selection || selection.r2 < 0) { notify('Selecciona primero una celda de la fila que quieres borrar.'); return; }
    const from = Math.max(selection.r1, 0);
    const to = selection.r2;
    const ids = new Set(rows.slice(from, to + 1).map((r) => r.id));
    pushUndo();
    // A merged cell that loses some of its rows gets shorter; one whose top row is deleted disappears with it.
    setCellStyles((prev) => {
      const next = new Map(prev);
      merges.forEach((m) => {
        if (m.r1 >= from && m.r1 <= to) return;
        const removed = Math.max(0, Math.min(m.r2, to) - Math.max(m.r1, from) + 1);
        if (removed === 0) return;
        const key = mergeKey(m);
        const cur = { ...(next.get(key) ?? {}) };
        const newRs = m.r2 - m.r1 + 1 - removed;
        if (newRs > 1) cur.rs = newRs; else delete cur.rs;
        if (Object.keys(cur).length > 0) next.set(key, cur); else next.delete(key);
      });
      return next;
    });
    setRows((prev) => prev.filter((r) => !ids.has(r.id)));
    setSelection(null);
    setAnchor(null);
  };
  const deleteSelectedColumns = () => {
    if (!selection) { notify('Selecciona primero una celda de la columna que quieres borrar.'); return; }
    const from = selection.c1;
    const to = selection.c2;
    const ids = new Set(columns.slice(from, to + 1).map((c) => c.id));
    if (ids.size >= columns.length) { notify('La tabla necesita al menos una columna.'); return; }
    pushUndo();
    setCellStyles((prev) => {
      const next = new Map(prev);
      merges.forEach((m) => {
        if (m.c1 >= from && m.c1 <= to) return;
        const removed = Math.max(0, Math.min(m.c2, to) - Math.max(m.c1, from) + 1);
        if (removed === 0) return;
        const key = mergeKey(m);
        const cur = { ...(next.get(key) ?? {}) };
        const newCs = m.c2 - m.c1 + 1 - removed;
        if (newCs > 1) cur.cs = newCs; else delete cur.cs;
        if (Object.keys(cur).length > 0) next.set(key, cur); else next.delete(key);
      });
      return next;
    });
    setColumns((prev) => prev.filter((c) => !ids.has(c.id)));
    setSelection(null);
    setAnchor(null);
  };

  const handleCopy = async () => {
    const upper = (key: string, v: string) => (cellStyles.get(key)?.up ? v.toUpperCase() : v);
    const header = columns.map((c) => upper(headerKey(c.id), c.name)).join('\t');
    const body = rows
      .map((row, ri) => columns.map((col, ci) => {
        if (isCovered(ri, ci)) return '';
        const key = `${row.id}:${col.id}`;
        return upper(key, cells.get(key) ?? '');
      }).join('\t'))
      .join('\n');
    const text = [header, body].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify('Tabla copiada — puedes pegarla en Excel o WhatsApp.');
    } catch {
      alert('No se pudo copiar. Tu navegador bloqueó el acceso al portapapeles.');
    }
  };

  // ---- previous version (backup saved automatically on every save with changes) ----
  const restoreBackup = async () => {
    const { data } = await supabase.from('document_backups').select('snapshot, saved_at').eq('document_id', doc.id).maybeSingle();
    const snap = data?.snapshot;
    if (!snap || snap.type !== 'table') { notify('Aún no hay una versión anterior guardada de esta tabla.'); return; }
    const when = new Date(data.saved_at).toLocaleString('es-PE');
    if (!confirm(`Se va a cargar la versión anterior (guardada el ${when}). Reemplaza lo que ves ahora; podrás revisarla y pulsar Guardar para confirmarla. ¿Continuar?`)) return;

    // Rows/columns that still exist keep their id; ones deleted since then come back as new ones.
    const [{ data: dbCols }, { data: dbRows }] = await Promise.all([
      supabase.from('table_columns').select('id').eq('document_id', doc.id),
      supabase.from('table_rows').select('id').eq('document_id', doc.id),
    ]);
    const colIdsInDb = new Set((dbCols ?? []).map((c: any) => c.id));
    const rowIdsInDb = new Set((dbRows ?? []).map((r: any) => r.id));
    const stamp = Date.now();
    const colMap = new Map<string, string>();
    const rowMap = new Map<string, string>();

    const restoredCols = (snap.columns ?? []).map((c: any, i: number) => {
      const exists = colIdsInDb.has(c.id);
      const id = exists ? c.id : `new-col-r${stamp}-${i}`;
      colMap.set(c.id, id);
      return { ...c, id, position: i, data_type: c.data_type ?? 'text', ...(exists ? {} : { _new: true }) };
    });
    const restoredRows = (snap.rows ?? []).map((r: any, i: number) => {
      const exists = rowIdsInDb.has(r.id);
      const id = exists ? r.id : `new-row-r${stamp}-${i}`;
      rowMap.set(r.id, id);
      return { ...r, id, position: i, ...(exists ? {} : { _new: true }) };
    });

    const valueMap = new Map<string, string>();
    const colorMap = new Map<string, string>();
    const styleMap = new Map<string, CellStyle>();
    (snap.columns ?? []).forEach((c: any) => {
      const newId = colMap.get(c.id);
      if (!newId) return;
      if (c.color) colorMap.set(headerKey(newId), c.color);
      if (c.style) styleMap.set(headerKey(newId), c.style);
    });
    (snap.cells ?? []).forEach((c: any) => {
      const r = rowMap.get(c.row_id);
      const col = colMap.get(c.column_id);
      if (!r || !col) return;
      const key = `${r}:${col}`;
      valueMap.set(key, c.value ?? '');
      if (c.color) colorMap.set(key, c.color);
      if (c.style) styleMap.set(key, c.style);
    });

    pushUndo(); // so the restore itself can be undone
    setColumns(restoredCols);
    setRows(restoredRows);
    setCells(valueMap);
    setCellColors(colorMap);
    setCellStyles(styleMap);
    if (snap.title) setTitle(snap.title);
    setSelection(null);
    setAnchor(null);
    notify('Versión anterior cargada. Revísala y pulsa Guardar para confirmar.');
  };

  const save = async () => {
    if (!profile) return;
    setSaving(true);

    if (dirty) {
      // Keep what is stored right now as the single "previous version" before overwriting it.
      const snapshot = await fetchTableSnapshot(doc.id, doc.title);
      await supabase.from('document_backups').upsert(
        { document_id: doc.id, snapshot, saved_by: profile.id, saved_at: new Date().toISOString() },
        { onConflict: 'document_id' },
      );
    }

    await supabase.from('shared_documents').update({ title, updated_by: profile.id, updated_at: new Date().toISOString() }).eq('id', doc.id);

    const { data: existingCols } = await supabase.from('table_columns').select('id').eq('document_id', doc.id);
    const originalColIds = new Set((existingCols ?? []).map((c: any) => c.id));
    const colIdMap = new Map<string, string>();
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      const hk = headerKey(col.id);
      const colExtras = { color: cellColors.get(hk) ?? null, style: cellStyles.get(hk) ?? null };
      if (col._new) {
        const { data: created } = await supabase.from('table_columns').insert({ document_id: doc.id, name: col.name, position: i, data_type: col.data_type, ...colExtras }).select().single();
        if (created) colIdMap.set(col.id, created.id);
      } else {
        await supabase.from('table_columns').update({ name: col.name, position: i, data_type: col.data_type, ...colExtras }).eq('id', col.id);
        colIdMap.set(col.id, col.id);
        originalColIds.delete(col.id);
      }
    }
    for (const removedId of originalColIds) await supabase.from('table_columns').delete().eq('id', removedId);

    const { data: existingRows } = await supabase.from('table_rows').select('id').eq('document_id', doc.id);
    const originalRowIds = new Set((existingRows ?? []).map((r: any) => r.id));
    const rowIdMap = new Map<string, string>();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row._new) {
        const { data: created } = await supabase.from('table_rows').insert({ document_id: doc.id, position: i }).select().single();
        if (created) rowIdMap.set(row.id, created.id);
      } else {
        await supabase.from('table_rows').update({ position: i }).eq('id', row.id);
        rowIdMap.set(row.id, row.id);
        originalRowIds.delete(row.id);
      }
    }
    for (const removedId of originalRowIds) await supabase.from('table_rows').delete().eq('id', removedId);

    const cellRows: any[] = [];
    for (const row of rows) {
      const realRowId = rowIdMap.get(row.id) ?? row.id;
      for (const col of columns) {
        const realColId = colIdMap.get(col.id) ?? col.id;
        const key = `${row.id}:${col.id}`;
        cellRows.push({
          row_id: realRowId,
          column_id: realColId,
          value: cells.get(key) ?? '',
          color: cellColors.get(key) ?? null,
          style: cellStyles.get(key) ?? null,
        });
      }
    }
    if (cellRows.length > 0) {
      await supabase.from('table_cells').upsert(cellRows, { onConflict: 'row_id,column_id' });
    }

    await supabase.from('audit_logs').insert({ actor_name: profile.full_name, action: 'workspace document updated', target: title, detail: 'Tabla actualizada', document_id: doc.id });

    setSaving(false);
    notify('Documento actualizado.');
    onSaved();
    onClose();
  };

  const selectionOverlay = <div className="absolute inset-0 pointer-events-none ring-2 ring-inset ring-primary-500 bg-primary-500/10" />;

  // After adding a row or column, scroll the table so the new one is visible.
  const scrollBoxRef = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<'row' | 'col' | null>(null);
  const pendingFocus = useRef<{ r: number; c: number } | null>(null);
  useEffect(() => {
    const el = scrollBoxRef.current;
    const what = pendingScroll.current;
    if (el && what) {
      if (what === 'row') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      else el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
      pendingScroll.current = null;
    }
    if (pendingFocus.current) {
      const { r, c } = pendingFocus.current;
      pendingFocus.current = null;
      focusCell(r, c);
    }
  }, [rows.length, columns.length]);

  const toolbarEl = canEdit ? (
    <FormatToolbar
      state={{ b: flagOn('b'), i: flagOn('i'), u: flagOn('u'), up: flagOn('up'), a: alignState }}
      disabled={infos.length === 0}
      onBold={() => toggleFlag('b')}
      onItalic={() => toggleFlag('i')}
      onUnderline={() => toggleFlag('u')}
      onAlign={setAlign}
      onUpper={() => toggleFlag('up')}
      onColor={applyColor}
      currentColor={currentColor}
      typeValue={typeState}
      onType={applyType}
      fontSize={fontState}
      onFontSize={applyFontSize}
      onMerge={toggleMerge}
      mergeActive={mergeActive}
      onBorder={applyBorder}
      multiSelect={multi}
      onToggleMulti={() => { setMulti((v) => !v); setMultiPhase('first'); }}
    />
  ) : null;

  const moreItem = 'w-full text-left px-3 h-12 rounded-lg hover:bg-ink-50 flex items-center gap-3 text-sm text-ink-800 disabled:opacity-40 disabled:pointer-events-none';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:px-4">
      <div className="absolute inset-0 bg-ink-900/50" onClick={onClose} />
      {/* On a phone the editor is the whole screen; on a computer it is the usual centered window. */}
      <div className="relative bg-white shadow-xl w-full max-w-6xl h-[100dvh] sm:h-auto sm:max-h-[94vh] rounded-none sm:rounded-xl flex flex-col overflow-hidden">
        {/* Top bar (fixed): on a phone only the title, undo, "more" and close; the formatting tools sit in one row that slides sideways */}
        <div className="shrink-0 px-3 sm:px-6 pt-2 sm:pt-5 pb-2 sm:pb-3 border-b border-ink-100">
          <div className="flex items-center gap-1 sm:gap-2 sm:flex-wrap">
            <input
              className="text-base sm:text-lg font-bold text-ink-900 border-none focus:outline-none flex-1 min-w-0 sm:min-w-[160px]"
              value={title}
              onChange={(e) => { setTitle(e.target.value); setDirty(true); }}
              disabled={!canEdit}
            />
            {!isMobile && toolbarEl}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              {canEdit && (
                <button onClick={undo} disabled={!undoSnap} className={iconBtn} title="Deshacer el último cambio"><Undo2 size={17} /></button>
              )}
              {canEdit && (
                <button
                  onClick={restoreBackup}
                  disabled={!backupInfo}
                  className={cn(iconBtn, 'hidden sm:flex')}
                  title={backupInfo ? `Cargar la versión anterior (guardada el ${new Date(backupInfo.saved_at).toLocaleString('es-PE')})` : 'Aún no hay una versión anterior guardada'}
                >
                  <RotateCcw size={16} />
                </button>
              )}
              <button onClick={handleCopy} className={cn(iconBtn, 'hidden sm:flex')} title="Copiar tabla"><ClipboardCopy size={16} /></button>
              <button onClick={() => setShareOpen(true)} className={cn(iconBtn, 'hidden sm:flex')} title="Compartir"><Share2 size={16} /></button>
              <button onClick={() => setMoreOpen(true)} className={cn(iconBtn, 'sm:hidden')} title="Más opciones"><DotsIcon /></button>
              <button onClick={onClose} className={iconBtn} title="Cerrar"><X size={18} /></button>
            </div>
          </div>
          {isMobile && toolbarEl && <div className="mt-2">{toolbarEl}</div>}
          {multi && (
            <div className="mt-2 rounded-md bg-primary-50 text-primary-800 text-xs px-3 py-1.5 flex items-center justify-between gap-2">
              <span>{multiPhase === 'first' ? 'Toca la primera celda del rango' : 'Ahora toca la última celda'}</span>
              <button type="button" className="font-semibold underline" onClick={() => { setMulti(false); setMultiPhase('first'); }}>Listo</button>
            </div>
          )}
          {!isMobile && <div className="-mb-2 mt-1"><DocInfoLine doc={doc} owner={owner} /></div>}
        </div>

        {/* Middle: only the table scrolls. On a phone it uses the whole width and every cell is bigger to touch. */}
        <div className="flex-1 min-h-0 flex flex-col px-0 sm:px-6 py-0 sm:py-3">
          {loading ? (
            <div className="py-8 text-center text-sm text-ink-500">Cargando…</div>
          ) : (
            <>
              <div ref={scrollBoxRef} className="flex-1 min-h-0 overflow-auto border-y sm:border border-ink-300 sm:rounded-lg">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th className="sticky top-0 left-0 z-[31] w-9 min-w-[36px] bg-ink-100 border border-ink-200 shadow-[inset_-1px_-1px_0_#d1d5db]" />
                      {columns.map((col, ci) => (
                        <th key={col.id} className="sticky top-0 z-[21] bg-ink-100 border border-ink-200 p-0 font-normal shadow-[inset_0_-1px_0_#d1d5db]">
                          <div
                            className={cn('flex items-center justify-center h-6 text-[11px] font-semibold text-ink-500 select-none', canEdit && 'cursor-pointer hover:bg-ink-200/60')}
                            onClick={() => selectColumn(ci)}
                          >
                            {colLetter(ci)}
                          </div>
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th
                        className={cn('sticky top-[23px] left-0 z-30 bg-ink-100 border border-ink-200 text-[10px] font-semibold text-ink-400 select-none shadow-[inset_-1px_-1px_0_#d1d5db]', canEdit && 'cursor-pointer hover:bg-ink-200/60')}
                        title="Seleccionar la fila de títulos"
                        onClick={() => selectRow(-1)}
                      >
                        T
                      </th>
                      {columns.map((col, ci) => {
                        if (isCovered(-1, ci)) return null; // hidden under a merged title
                        const hk = headerKey(col.id);
                        const hcs = spanOf(-1, ci).cs;
                        const selectedHeader = !!selection && selection.r1 <= -1 && selection.r2 >= -1 && ci <= selection.c2 && ci + hcs - 1 >= selection.c1;
                        const style = cellStyles.get(hk) ?? {};
                        const bg = resolveColor(cellColors.get(hk));
                        return (
                          <th
                            key={col.id}
                            colSpan={hcs > 1 ? hcs : undefined}
                            className="sticky top-[23px] z-20 bg-ink-50 border border-ink-200 p-0 shadow-[inset_0_-1px_0_#d1d5db]"
                            style={{ ...(bg !== 'transparent' ? { backgroundColor: bg } : null), ...borderStyle(style.bd) }}
                            onMouseDown={(e) => handleCellMouseDown(e, -1, ci)}
                          >
                            <input
                              data-cell={`-1:${ci}`}
                              className="w-full min-w-[140px] sm:min-w-[120px] px-2 bg-transparent outline-none text-xs text-ink-800"
                              style={{
                                height: Math.max(isMobile ? 44 : 36, Math.ceil((style.fs ?? DEFAULT_FONT) * 1.9)),
                                fontSize: style.fs ?? (isMobile ? 14 : undefined),
                                textAlign: style.a ?? 'left',
                                fontWeight: isFlagOn(hk, 'b') ? 700 : 400,
                                fontStyle: style.i ? 'italic' : 'normal',
                                textDecoration: style.u ? 'underline' : 'none',
                                textTransform: style.up ? 'uppercase' : 'none',
                                color: contrastText(bg),
                              }}
                              value={col.name}
                              onChange={(e) => renameColumn(col.id, e.target.value)}
                              onFocus={() => handleCellFocus(-1, ci)}
                              onKeyDown={(e) => onCellKeyDown(e, -1, ci)}
                              readOnly={!canEdit || multi}
                            />
                            {selectedHeader && selectionOverlay}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={row.id} style={{ height: rowMinHeight(ri) }}>
                        <td
                          className={cn('sticky left-0 z-10 bg-ink-100 border border-ink-200 text-center text-[11px] font-semibold text-ink-500 select-none shadow-[inset_-1px_0_0_#d1d5db]', canEdit && 'cursor-pointer hover:bg-ink-200/60')}
                          onClick={() => selectRow(ri)}
                        >
                          {ri + 1}
                        </td>
                        {columns.map((col, ci) => {
                          if (isCovered(ri, ci)) return null; // hidden under a merged cell
                          const { rs, cs } = spanOf(ri, ci);
                          const key = `${row.id}:${col.id}`;
                          const value = cells.get(key) ?? '';
                          const style = cellStyles.get(key) ?? {};
                          const type = effType(key, col);
                          const bg = resolveColor(cellColors.get(key));
                          const align = style.a ?? (type === 'number' ? 'right' : 'left');
                          const textStyle = {
                            textAlign: align,
                            fontSize: style.fs ?? (isMobile ? 14 : undefined),
                            fontWeight: style.b ? 700 : 400,
                            fontStyle: style.i ? 'italic' : 'normal',
                            textDecoration: style.u ? 'underline' : 'none',
                            textTransform: style.up ? 'uppercase' : 'none',
                            color: contrastText(bg),
                          } as const;
                          const selectedHere = !!selection && ri <= selection.r2 && ri + rs - 1 >= selection.r1 && ci <= selection.c2 && ci + cs - 1 >= selection.c1;
                          return (
                            <td
                              key={col.id}
                              rowSpan={rs > 1 ? rs : undefined}
                              colSpan={cs > 1 ? cs : undefined}
                              className="border border-ink-200 p-0 relative"
                              style={{ backgroundColor: bg, ...borderStyle(style.bd) }}
                              onMouseDown={(e) => handleCellMouseDown(e, ri, ci)}
                            >
                              {type === 'status' ? (
                                <select
                                  data-cell={`${ri}:${ci}`}
                                  className="absolute inset-0 w-full h-full px-1 bg-transparent outline-none text-xs text-ink-900"
                                  style={textStyle}
                                  value={value}
                                  onChange={(e) => setCell(row.id, col.id, e.target.value)}
                                  onFocus={() => handleCellFocus(ri, ci)}
                                  disabled={!canEdit}
                                >
                                  <option value="">—</option>
                                  {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                                </select>
                              ) : (
                                <input
                                  data-cell={`${ri}:${ci}`}
                                  type={type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'}
                                  className={cn('absolute inset-0 w-full h-full px-2 bg-transparent outline-none text-xs text-ink-900', '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none')}
                                  style={textStyle}
                                  value={value}
                                  onChange={(e) => setCell(row.id, col.id, e.target.value)}
                                  onFocus={() => handleCellFocus(ri, ci)}
                                  onKeyDown={(e) => onCellKeyDown(e, ri, ci)}
                                  inputMode={multi ? 'none' : undefined}
                                  readOnly={!canEdit || multi}
                                />
                              )}
                              {selectedHere && selectionOverlay}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="hidden sm:flex shrink-0 items-center justify-between gap-3 mt-2">
                <p className="text-[11px] text-ink-400">
                  {canEdit
                    ? 'Clic en una celda para darle formato · Enter baja a la celda de abajo (Mayús+Enter, sube) · Shift+clic selecciona varias (o usa «Varias») · el número de fila, la letra de columna o la «T» las seleccionan completas · los cambios se aplican al pulsar Guardar.'
                    : 'Solo puedes ver esta tabla — no tienes permiso de edición.'}
                </p>
                <span className="text-[11px] text-ink-400 shrink-0">{rows.length} filas · {columns.length} columnas</span>
              </div>
            </>
          )}
        </div>

        {/* Bottom bar (fixed): add / delete and save, compact on a phone */}
        <div className="shrink-0 px-3 sm:px-6 pt-2 sm:pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-3 border-t border-ink-100 bg-white">
          {canEdit && !loading && (
            <div className="grid grid-cols-4 gap-2 mb-2 sm:mb-3 sm:flex sm:flex-wrap sm:items-center">
              <button className="btn-secondary h-10 sm:h-8 text-xs px-2" onClick={addColumn}>
                <Plus size={14} /> <span className="sm:hidden">Col.</span><span className="hidden sm:inline">Columna</span>
              </button>
              <button className="btn-secondary h-10 sm:h-8 text-xs px-2" onClick={addRow}>
                <Plus size={14} /> Fila
              </button>
              <div className="contents sm:flex sm:ml-auto sm:items-center sm:gap-2">
                <button
                  className="h-10 sm:h-8 px-2 sm:px-3 rounded-lg text-xs font-medium text-red-600 border border-red-200 hover:bg-red-50 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none"
                  onClick={deleteSelectedColumns}
                  disabled={!selection}
                  title={selection ? 'Borrar la(s) columna(s) seleccionada(s)' : 'Selecciona primero una celda de la columna'}
                >
                  <Trash2 size={14} /> <span className="sm:hidden">Col.</span><span className="hidden sm:inline">Borrar columna</span>
                </button>
                <button
                  className="h-10 sm:h-8 px-2 sm:px-3 rounded-lg text-xs font-medium text-red-600 border border-red-200 hover:bg-red-50 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none"
                  onClick={deleteSelectedRows}
                  disabled={!selection || selection.r2 < 0}
                  title={selection ? 'Borrar la(s) fila(s) seleccionada(s)' : 'Selecciona primero una celda de la fila'}
                >
                  <Trash2 size={14} /> <span className="sm:hidden">Fila</span><span className="hidden sm:inline">Borrar fila</span>
                </button>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <button className="btn-secondary flex-1 h-11 sm:h-auto" onClick={onClose}>{canEdit ? 'Cancelar' : 'Cerrar'}</button>
            {canEdit && <button className="btn-primary flex-1 h-11 sm:h-auto" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>}
          </div>
          <div className="hidden sm:block"><ActivityPanel docId={doc.id} /></div>
        </div>
      </div>

      {moreOpen && (
        <ToolbarPanel anchor={null} title="Más opciones" onClose={() => setMoreOpen(false)}>
          <div className="space-y-1 pb-1">
            {canEdit && (
              <button className={moreItem} disabled={!backupInfo} onClick={() => { setMoreOpen(false); restoreBackup(); }}>
                <RotateCcw size={18} /> Cargar la versión anterior
              </button>
            )}
            <button className={moreItem} onClick={() => { setMoreOpen(false); handleCopy(); }}><ClipboardCopy size={18} /> Copiar tabla</button>
            <button className={moreItem} onClick={() => { setMoreOpen(false); setShareOpen(true); }}><Share2 size={18} /> Compartir</button>
            <button className={moreItem} onClick={() => { setMoreOpen(false); setActivityOpen(true); }}><History size={18} /> Ver actividad</button>
          </div>
        </ToolbarPanel>
      )}
      {activityOpen && (
        <ToolbarPanel anchor={null} title="Actividad" onClose={() => setActivityOpen(false)}>
          <ActivityPanel docId={doc.id} startOpen />
        </ToolbarPanel>
      )}
      {shareOpen && <ShareModal docId={doc.id} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

function ShareModal({ docId, onClose }: { docId: string; onClose: () => void }) {
  const [people, setPeople] = useState<any[]>([]);
  const [shares, setShares] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const [{ data: ppl }, { data: shr }] = await Promise.all([
      supabase.rpc('get_shareable_users'),
      supabase.from('shared_document_users').select('*').eq('document_id', docId),
    ]);
    setPeople(ppl ?? []);
    setShares(shr ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [docId]);

  const shareMap = new Map(shares.map((s: any) => [s.user_id, s]));

  const setPermission = async (userId: string, permission: 'view' | 'edit' | null) => {
    setSavingId(userId);
    if (permission === null) {
      await supabase.from('shared_document_users').delete().eq('document_id', docId).eq('user_id', userId);
    } else {
      await supabase.from('shared_document_users').upsert({ document_id: docId, user_id: userId, permission }, { onConflict: 'document_id,user_id' });
    }
    await load();
    setSavingId(null);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-ink-900/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-ink-900">Compartir y acceso</h3>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700"><X size={18} /></button>
        </div>
        {loading ? (
          <div className="py-6 text-center text-sm text-ink-500">Cargando…</div>
        ) : (
          <div className="divide-y divide-ink-50">
            {people.map((p) => {
              const current = shareMap.get(p.id);
              return (
                <div key={p.id} className="flex items-center gap-3 py-2.5">
                  <Avatar initials={p.initials} color={p.avatar_color} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-ink-900 truncate">{p.full_name}</div>
                    <div className="text-xs text-ink-500 capitalize">{p.role}</div>
                  </div>
                  <select
                    className="input h-8 text-xs w-28"
                    value={current?.permission ?? 'none'}
                    disabled={savingId === p.id}
                    onChange={(e) => setPermission(p.id, e.target.value === 'none' ? null : (e.target.value as 'view' | 'edit'))}
                  >
                    <option value="none">Sin acceso</option>
                    <option value="view">Ver</option>
                    <option value="edit">Editar</option>
                  </select>
                </div>
              );
            })}
            {people.length === 0 && <div className="py-6 text-center text-sm text-ink-400">No hay técnicos ni supervisores disponibles.</div>}
          </div>
        )}
        <button className="btn-secondary w-full mt-5" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  );
}
