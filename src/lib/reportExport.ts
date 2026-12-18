import { jsPDF } from 'jspdf';
import { buildXlsx, downloadBytes, type Sheet } from './xlsxWriter';

// Export of the Reports screen. It only writes out the figures the screen already shows (the person's own view,
// limited by what their account can read), so it adds no access and calculates nothing new except shares of a total.
export type ReportData = {
  generatedAt: Date;
  generatedBy: string;
  kpis: { total: number; completed: number; completionRate: number; urgentOpen: number };
  monthlyCreated: { label: string; value: number }[];
  byService: { label: string; value: number }[];
  byPriority: { label: string; value: number }[];
  weeklyCompleted: { label: string; value: number }[];
  leaderboard: { name: string; completed: number; share: number }[];
};

// Service types are stored in English; the exported file is in Spanish (same names the operations panel uses).
const SERVICE_ES: Record<string, string> = {
  CCTV: 'CCTV', 'Access Control': 'Control de Acceso', 'Fire Alarm': 'Alarma contra Incendio',
  'Fire Water': 'Alarma de Agua', BMS: 'BMS', 'Electronic Security': 'Seguridad Electrónica',
};
const serviceName = (label: string) => SERVICE_ES[label] ?? label;

const TITLE = 'Reportes y Analítica';
const SUBTITLE = 'Desempeño operativo e indicadores del equipo';
const NOTE_WEEK = 'Nota: «Trabajos completados esta semana» y el ranking de técnicos usan la fecha programada y el estado actual de cada orden, porque el sistema no guarda la fecha exacta en que una orden se completó.';
const NOTE_SCOPE = 'Incluye únicamente las órdenes a las que tiene acceso la persona que genera el reporte.';

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const when = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0);
const fmtPct = (n: number) => `${n.toLocaleString('es-PE', { maximumFractionDigits: 1 })}%`;
const sum = (rows: { value: number }[]) => rows.reduce((n, r) => n + r.value, 0);

export const reportFileName = (d: ReportData, ext: 'pdf' | 'xlsx') => `reporte-operaciones-${isoDay(d.generatedAt)}.${ext}`;

// ---------------------------------------------------------------- PDF
function fit(doc: jsPDF, text: string, maxW: number): string {
  if (doc.getTextWidth(text) <= maxW) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxW) t = t.slice(0, -1);
  return `${t}...`;
}

export function buildReportPdf(d: ReportData): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 15, W = 180, PAGE_H = 297, BOTTOM = 20, ROW = 7;
  let y = 15;

  const newPage = () => { doc.addPage(); y = 18; };
  const ensure = (h: number) => { if (y + h > PAGE_H - BOTTOM) newPage(); };

  // header
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(120);
  doc.text('ELECTRONICS SELECOM', M, y);
  doc.setFontSize(18); doc.setTextColor(17, 24, 39);
  doc.text(TITLE, M, y + 8);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90);
  doc.text(SUBTITLE, M, y + 14);
  doc.setFontSize(9);
  doc.text(`Generado el ${when(d.generatedAt)}${d.generatedBy ? ` por ${d.generatedBy}` : ''}`, M, y + 20);
  doc.setDrawColor(209, 213, 219); doc.line(M, y + 24, M + W, y + 24);
  y += 33;

  const section = (title: string, sub?: string) => {
    ensure(30);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(17, 24, 39);
    doc.text(title, M, y);
    if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(120); doc.text(sub, M, y + 4.5); }
    y += sub ? 8 : 5;
  };

  const table = (head: string[], body: string[][], widths: number[], align: ('left' | 'right')[]) => {
    const drawHead = () => {
      doc.setFillColor(229, 231, 235); doc.rect(M, y, W, ROW, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(55, 65, 81);
      let x = M;
      head.forEach((h, i) => {
        if (align[i] === 'right') doc.text(h, x + widths[i] - 2, y + 4.8, { align: 'right' }); else doc.text(h, x + 2, y + 4.8);
        x += widths[i];
      });
      y += ROW;
    };
    drawHead();
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    if (body.length === 0) {
      doc.setTextColor(120); doc.text('Sin datos', M + 2, y + 4.8); y += ROW;
    }
    body.forEach((row) => {
      if (y + ROW > PAGE_H - BOTTOM) { newPage(); drawHead(); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); }
      doc.setTextColor(17, 24, 39);
      let x = M;
      row.forEach((cell, i) => {
        const text = fit(doc, cell, widths[i] - 4);
        if (align[i] === 'right') doc.text(text, x + widths[i] - 2, y + 4.8, { align: 'right' }); else doc.text(text, x + 2, y + 4.8);
        x += widths[i];
      });
      doc.setDrawColor(229, 231, 235); doc.line(M, y + ROW, M + W, y + ROW);
      y += ROW;
    });
    y += 7;
  };

  section('Indicadores');
  table(['Indicador', 'Valor'], [
    ['Órdenes totales', String(d.kpis.total)],
    ['Completadas', String(d.kpis.completed)],
    ['Tasa de finalización', `${d.kpis.completionRate}%`],
    ['Urgentes sin resolver', String(d.kpis.urgentOpen)],
  ], [130, 50], ['left', 'right']);

  section('Órdenes creadas por mes', 'Últimos 7 meses');
  table(['Mes', 'Órdenes'], d.monthlyCreated.map((r) => [r.label, String(r.value)]), [130, 50], ['left', 'right']);

  const sService = sum(d.byService);
  section('Por tipo de servicio', 'Histórico');
  table(['Tipo de servicio', 'Órdenes', '% del total'], d.byService.map((r) => [serviceName(r.label), String(r.value), fmtPct(pct(r.value, sService))]), [100, 40, 40], ['left', 'right', 'right']);

  const sPriority = sum(d.byPriority);
  section('Distribución por prioridad', 'Histórico');
  table(['Prioridad', 'Órdenes', '% del total'], d.byPriority.map((r) => [r.label, String(r.value), fmtPct(pct(r.value, sPriority))]), [100, 40, 40], ['left', 'right', 'right']);

  section('Trabajos completados esta semana', 'Conteo diario');
  table(['Día', 'Completados'], d.weeklyCompleted.map((r) => [r.label, String(r.value)]), [130, 50], ['left', 'right']);

  section('Ranking de técnicos', 'Por trabajos completados (histórico)');
  table(['#', 'Técnico', 'Completados', '% del total completado'], d.leaderboard.map((r, i) => [String(i + 1), r.name, String(r.completed), `${r.share}%`]), [14, 90, 36, 40], ['left', 'left', 'right', 'right']);

  // notes
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(110);
  const notes = [...doc.splitTextToSize(NOTE_WEEK, W), ...doc.splitTextToSize(NOTE_SCOPE, W)] as string[];
  ensure(notes.length * 4 + 4);
  doc.text(notes, M, y);

  // page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(140);
    doc.text(`Página ${i} de ${pages}`, M + W, PAGE_H - 10, { align: 'right' });
    doc.text('Electronics Selecom', M, PAGE_H - 10);
  }
  return doc;
}

// ---------------------------------------------------------------- Excel
export function buildReportWorkbook(d: ReportData): Uint8Array {
  const head = (...labels: string[]) => labels.map((v) => ({ v, style: 'header' as const }));
  const note = (v: string) => ({ v, style: 'note' as const });
  const sService = sum(d.byService);
  const sPriority = sum(d.byPriority);

  const sheets: Sheet[] = [
    {
      name: 'Resumen', widths: [34, 30],
      rows: [
        [{ v: TITLE, style: 'title' }],
        [note(SUBTITLE)],
        [],
        ['Generado el', when(d.generatedAt)],
        ['Generado por', d.generatedBy || ''],
        [],
        head('Indicador', 'Valor'),
        ['Órdenes totales', d.kpis.total],
        ['Completadas', d.kpis.completed],
        ['Tasa de finalización (%)', d.kpis.completionRate],
        ['Urgentes sin resolver', d.kpis.urgentOpen],
        [],
        [note(NOTE_WEEK)],
        [note(NOTE_SCOPE)],
      ],
    },
    { name: 'Por mes', widths: [26, 18], rows: [head('Mes (últimos 7 meses)', 'Órdenes creadas'), ...d.monthlyCreated.map((r) => [r.label, r.value])] },
    { name: 'Por servicio', widths: [32, 14, 14], rows: [head('Tipo de servicio', 'Órdenes', '% del total'), ...d.byService.map((r) => [serviceName(r.label), r.value, pct(r.value, sService)])] },
    { name: 'Por prioridad', widths: [24, 14, 14], rows: [head('Prioridad', 'Órdenes', '% del total'), ...d.byPriority.map((r) => [r.label, r.value, pct(r.value, sPriority)])] },
    { name: 'Esta semana', widths: [20, 24], rows: [head('Día', 'Trabajos completados'), ...d.weeklyCompleted.map((r) => [r.label, r.value]), [], [note(NOTE_WEEK)]] },
    { name: 'Técnicos', widths: [6, 34, 22, 26], rows: [head('#', 'Técnico', 'Trabajos completados', '% del total completado'), ...d.leaderboard.map((r, i) => [i + 1, r.name, r.completed, r.share]), [], [note(NOTE_WEEK)]] },
  ];
  return buildXlsx(sheets);
}

// ---------------------------------------------------------------- entry points used by the screen
export async function exportReportPdf(d: ReportData): Promise<void> {
  buildReportPdf(d).save(reportFileName(d, 'pdf'));
}

export async function exportReportExcel(d: ReportData): Promise<void> {
  downloadBytes(buildReportWorkbook(d), reportFileName(d, 'xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
