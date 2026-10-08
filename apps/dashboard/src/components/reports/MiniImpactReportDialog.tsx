import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Loader2, FileDown } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { useToast } from '@/hooks/use-toast';
import type { ReportEvent } from '@/hooks/reports/types';

interface AutoStats {
  filledSlots: number;
  totalSlots: number;
  checkedInCount: number;
  confirmedCount: number;
  guestList: { timeslot: string }[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedEvents: ReportEvent[];
  eventPodIds: string[]; // distinct pod ids assigned to the selected event(s)
  stats: AutoStats;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

function parseHHMM(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function hoursOperated(events: ReportEvent[]): number {
  let total = 0;
  events.forEach(e => {
    const start = parseHHMM(e.start_time);
    let end = parseHHMM(e.end_time);
    if (end <= start) end += 24 * 60;
    total += (end - start) / 60;
  });
  return Math.round(total * 10) / 10;
}

function peakHour(guestList: { timeslot: string }[]): string {
  if (!guestList.length) return '—';
  const counts = new Map<string, number>();
  guestList.forEach(g => {
    if (!g.timeslot || g.timeslot === '—') return;
    const startHHMM = g.timeslot.split('-')[0];
    if (!startHHMM) return;
    const h = parseInt(startHHMM.split(':')[0], 10);
    if (isNaN(h)) return;
    const bucket = `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  });
  if (!counts.size) return '—';
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
}

function dateRangeLabel(events: ReportEvent[]): string {
  if (!events.length) return '';
  const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
  const first = format(new Date(sorted[0].event_date + 'T00:00:00'), 'dd MMM yyyy');
  if (sorted.length === 1) return first;
  const last = format(new Date(sorted[sorted.length - 1].event_date + 'T00:00:00'), 'dd MMM yyyy');
  return `${first} – ${last}`;
}

const LOGO_SVG = `<svg viewBox="0 0 322 29" xmlns="http://www.w3.org/2000/svg" fill="none" style="width:150px;height:auto;display:block;">
<path d="M0.593668 28.9042C0.265588 28.9042 0 28.6339 0 28.3015L0 0.602652C0 0.270254 0.265588 0 0.593668 0L11.2016 0C13.3547 0 15.1882 0.41911 16.7036 1.25589C18.2205 2.08399 19.3751 3.23727 20.1705 4.71427C20.9744 6.18116 21.3763 7.87494 21.3763 9.79562C21.3763 11.7134 20.9687 13.4072 20.1563 14.8755C19.3425 16.3439 18.1637 17.487 16.6213 18.305C15.0874 19.123 13.2297 19.5334 11.0482 19.5334L4.50364 19.5334C4.17556 19.5334 3.90997 19.2632 3.90997 18.9308L3.90997 15.2383C3.90997 14.9059 4.17556 14.6356 4.50364 14.6356L10.0781 14.6356C11.2328 14.6356 12.1844 14.4333 12.9343 14.0286C13.6913 13.6139 14.2551 13.0459 14.6244 12.3204C15.0036 11.5862 15.1925 10.7451 15.1925 9.79562C15.1925 8.83456 15.0036 7.99778 14.6244 7.2824C14.2551 6.55836 13.6913 5.99761 12.9343 5.60307C12.1759 5.19841 11.2144 4.99609 10.0497 4.99609L6.59709 4.99609C6.26902 4.99609 6.00343 5.26634 6.00343 5.59874L6.00343 28.3015C6.00343 28.6339 5.73784 28.9042 5.40976 28.9042H0.593668ZM66.5035 22.882V28.9042L42.7526 28.9042V22.882L66.5035 22.882ZM74.8163 14.4521C74.8163 9.79562 71.0938 6.02218 66.5035 6.02218L42.7526 6.02218C38.1609 6.02218 34.4398 9.79562 34.4398 14.4521C34.4398 19.1085 38.1609 22.882 42.7526 22.882V28.9042L42.3833 28.8998C34.6841 28.7018 28.5017 22.3097 28.5017 14.4521C28.5017 6.4702 34.8815 0 42.7526 0L66.5035 0C74.3732 0 80.7544 6.4702 80.7544 14.4521C80.7544 22.3097 74.572 28.7018 66.8714 28.8998L66.5035 28.9042V22.882C71.0938 22.882 74.8163 19.1085 74.8163 14.4521ZM88.4735 28.9042C88.1454 28.9042 87.8798 28.6339 87.8798 28.3015V0.602652C87.8798 0.270254 88.1454 0 88.4735 0L105.639 0C105.967 0 106.234 0.270254 106.234 0.602652V4.43679C106.234 4.76919 105.967 5.038 105.639 5.038L94.2326 5.038C93.9046 5.038 93.639 5.30825 93.639 5.64065V11.3232C93.639 11.6571 93.9046 11.9259 94.2326 11.9259H104.696C105.024 11.9259 105.289 12.1961 105.289 12.5285V16.3626C105.289 16.695 105.024 16.9639 104.696 16.9639L94.2326 16.9639C93.9046 16.9639 93.639 17.2341 93.639 17.5665V23.2635C93.639 23.5959 93.9046 23.8647 94.2326 23.8647L105.693 23.8647C106.021 23.8647 106.286 24.135 106.286 24.4674V28.3015C106.286 28.6339 106.021 28.9042 105.693 28.9042L88.4735 28.9042ZM114.005 5.038C113.677 5.038 113.412 4.76919 113.412 4.43679V0.602652C113.412 0.270254 113.677 0 114.005 0L135.975 0C136.304 0 136.569 0.270254 136.569 0.602652V4.43679C136.569 4.76919 136.304 5.038 135.975 5.038L128.53 5.038C128.202 5.038 127.937 5.30825 127.937 5.64065V28.3015C127.937 28.6339 127.671 28.9042 127.343 28.9042H122.638C122.31 28.9042 122.044 28.6339 122.044 28.3015V5.64065C122.044 5.30825 121.779 5.038 121.45 5.038L114.005 5.038ZM149.039 0C149.367 0 149.633 0.270254 149.633 0.602652V28.3015C149.633 28.6339 149.367 28.9042 149.039 28.9042H144.288C143.96 28.9042 143.695 28.6339 143.695 28.3015V0.602652C143.695 0.270254 143.96 0 144.288 0L149.039 0ZM181.604 9.56439C181.661 9.91991 181.384 10.235 181.029 10.235H176.285C175.99 10.235 175.743 10.0124 175.679 9.71903C175.565 9.17418 175.372 8.64813 175.106 8.15965C174.783 7.55844 174.347 7.0266 173.821 6.59449C173.281 6.15514 172.666 5.81985 172.007 5.60452C171.331 5.37617 170.596 5.262 169.803 5.262C168.369 5.262 167.119 5.62331 166.054 6.34736C164.99 7.06129 164.165 8.10473 163.578 9.47912C162.992 10.8434 162.698 12.5011 162.698 14.4521C162.698 16.4566 162.992 18.1431 163.578 19.5074C164.173 20.8717 165.003 21.9021 166.068 22.5987C167.133 23.2939 168.363 23.6422 169.762 23.6422C170.547 23.6422 171.273 23.5367 171.941 23.3271C172.59 23.1306 173.199 22.8184 173.74 22.4065C174.263 21.9946 174.703 21.4859 175.04 20.9093C175.312 20.454 175.52 19.9497 175.663 19.3947C175.736 19.1129 175.98 18.9033 176.267 18.9048L181.03 18.9279C181.385 18.9293 181.661 19.2444 181.597 19.5985C181.398 20.6694 181.044 21.7027 180.546 22.6681C179.942 23.8575 179.126 24.9255 178.097 25.8678C177.078 26.8028 175.859 27.5442 174.443 28.0934C173.037 28.6339 171.445 28.9042 169.667 28.9042C167.196 28.9042 164.986 28.3362 163.037 27.2003C161.097 26.0643 159.563 24.4211 158.435 22.2692C157.318 20.1173 156.758 17.5116 156.758 14.4521C156.758 11.3839 157.326 8.77386 158.462 6.62194C159.6 4.47003 161.142 2.82972 163.091 1.7039C165.04 0.567967 167.231 0 169.667 0C171.273 0 172.762 0.228343 174.132 0.686474C175.513 1.1446 176.735 1.81374 177.799 2.69242C178.864 3.56244 179.731 4.629 180.397 5.89356C180.981 6.98036 181.382 8.20445 181.604 9.56439ZM204.892 8.47326C204.587 8.47326 204.335 8.2348 204.268 7.93275C204.084 7.08152 203.659 6.40083 202.993 5.89067C202.194 5.27646 201.107 4.97152 199.735 4.97152C198.802 4.97152 198.014 5.10881 197.372 5.3834C196.731 5.64787 196.238 6.01929 195.895 6.49477C195.561 6.97024 195.393 7.51075 195.393 8.11484C195.375 8.61922 195.477 9.05857 195.697 9.43432C195.926 9.80863 196.238 10.1338 196.633 10.4084C197.029 10.6729 197.487 10.907 198.007 11.1093C198.525 11.3015 199.079 11.4648 199.668 11.6021L202.097 12.2077C203.276 12.4823 204.357 12.8479 205.342 13.306C206.328 13.7627 207.181 14.3263 207.902 14.994C208.617 15.6545 209.188 16.4595 209.579 17.357C209.982 18.2631 210.19 19.3008 210.198 20.4728C210.19 22.1941 209.766 23.687 208.931 24.9501C208.105 26.2031 206.907 27.1786 205.342 27.8737C203.786 28.5602 201.907 28.9042 199.708 28.9042C197.527 28.9042 195.626 28.5559 194.007 27.8607C192.398 27.1656 191.14 26.1351 190.234 24.7709C189.428 23.5396 188.968 22.0467 188.849 20.2922C188.84 20.1303 188.897 19.9728 189.006 19.8557C189.117 19.7401 189.269 19.6751 189.428 19.6765H193.796C194.108 19.6765 194.362 19.9236 194.413 20.2358C194.527 20.9353 194.766 21.5365 195.129 22.0394C195.595 22.6609 196.216 23.132 196.99 23.4528C197.772 23.7636 198.657 23.9196 199.641 23.9196C200.61 23.9196 201.449 23.7737 202.162 23.4803C202.884 23.1869 203.442 22.7794 203.838 22.2577C204.234 21.7359 204.432 21.1362 204.432 20.4598C204.432 19.8283 204.251 19.2964 203.891 18.8672C203.538 18.4365 203.02 18.0709 202.334 17.7688C201.657 17.4653 200.826 17.1908 199.84 16.9451L196.897 16.1748C194.619 15.5981 192.82 14.6978 191.5 13.4708C190.181 12.2438 189.526 10.5919 189.535 8.51372C189.526 6.81127 189.961 5.3227 190.841 4.05092C191.729 2.77914 192.948 1.78483 194.496 1.0709C196.044 0.356966 197.803 0 199.773 0C201.779 0 203.53 0.356966 205.025 1.0709C206.53 1.78483 207.7 2.77914 208.535 4.05092C209.268 5.16662 209.69 6.43551 209.8 7.86193C209.826 8.19578 209.556 8.47181 209.225 8.47181L204.892 8.47326Z" fill="#F0F0EE"/>
<path d="M301.26 28.9042V0H311.027C313.285 0 315.138 0.385766 316.587 1.1573C318.036 1.91942 319.109 2.96852 319.805 4.30459C320.502 5.64065 320.85 7.16019 320.85 8.86321C320.85 10.5662 320.502 12.0764 319.805 13.3936C319.109 14.7109 318.041 15.7458 316.602 16.4986C315.162 17.2419 313.322 17.6135 311.083 17.6135H303.18V14.4521H310.97C312.513 14.4521 313.755 14.2263 314.696 13.7747C315.647 13.323 316.333 12.6832 316.757 11.8552C317.190 11.0179 317.406 10.0205 317.406 8.86321C317.406 7.70591 317.190 6.69445 316.757 5.82883C316.324 4.96321 315.632 4.29518 314.682 3.82473C313.732 3.34487 312.476 3.10495 310.914 3.10495H304.760V28.9042H301.260ZM314.866 15.9199L321.979 28.9042H317.914L310.914 15.9199H314.866Z" fill="#F0F0EE"/>
<path d="M275.588 0L284.169 24.3315H284.508L293.089 0H296.758L286.145 28.9042H282.532L271.918 0H275.588Z" fill="#F0F0EE"/>
<path d="M248.554 28.9042V0H258.659C260.673 0 262.333 0.348131 263.641 1.04439C264.949 1.73124 265.923 2.65802 266.563 3.82473C267.202 4.98203 267.522 6.26634 267.522 7.67768C267.522 8.91966 267.301 9.94524 266.859 10.7544C266.426 11.5636 265.852 12.2034 265.137 12.6738C264.431 13.1443 263.665 13.4924 262.837 13.7182V14.0005C263.721 14.0569 264.610 14.3674 265.504 14.932C266.398 15.4965 267.146 16.3057 267.748 17.3595C268.350 18.4133 268.651 19.7023 268.651 21.2265C268.651 22.6755 268.322 23.9787 267.663 25.1359C267.005 26.2932 265.965 27.2106 264.544 27.8881C263.124 28.5655 261.275 28.9042 258.998 28.9042H248.554ZM252.054 25.7993H258.998C261.284 25.7993 262.907 25.3571 263.867 24.4726C264.836 23.5788 265.321 22.4967 265.321 21.2265C265.321 20.248 265.071 19.3448 264.573 18.5168C264.074 17.6794 263.363 17.0113 262.441 16.5127C261.519 16.0046 260.428 15.7505 259.167 15.7505H252.054V25.7993ZM252.054 12.7021H258.546C259.6 12.7021 260.55 12.4951 261.397 12.0811C262.253 11.6671 262.931 11.0837 263.429 10.331C263.937 9.57829 264.191 8.69385 264.191 7.67768C264.191 6.40748 263.749 5.33016 262.865 4.44572C261.980 3.55187 260.578 3.10495 258.659 3.10495H252.054V12.7021Z" fill="#F0F0EE"/>
<path d="M226.198 28.9042V0H229.698V25.7993H243.134V28.9042H226.198Z" fill="#F0F0EE"/>
</svg>`;

function buildReportHtml(params: {
  client: string;
  venue: string;
  pkg: string;
  note: string;
  dateLabel: string;
  hours: string;
  stations: number;
  completed: number;
  available: number;
  fillRate: string;
  perStation: string;
  peak: string;
  reportDate: string;
  title: string;
  subtitle: string;
}) {
  const { client, venue, pkg, note, dateLabel, hours, stations, completed, available, fillRate, perStation, peak, reportDate, title, subtitle } = params;
  return `
<style>
  .poetics-report *, .poetics-report *::before, .poetics-report *::after { box-sizing: border-box; margin: 0; padding: 0; }
  .poetics-report { font-family: 'Figtree', -apple-system, system-ui, sans-serif; font-weight: 300; color: #F0F0EE; }
  .poetics-report .page {
    width: 210mm; min-height: 297mm; padding: 16mm 16mm 14mm; position: relative; overflow: hidden;
    background: radial-gradient(circle at 100% 0%, rgba(26,46,143,0.20) 0%, rgba(26,46,143,0) 38%),
                radial-gradient(circle at 0% 70%, rgba(74,26,107,0.16) 0%, rgba(74,26,107,0) 32%), #09090C;
  }
  .poetics-report .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
  .poetics-report .doc-pill {
    font-size: 9px; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase; color: #6EA8FE;
    border: 0.5px solid rgba(110,168,254,0.4); border-radius: 20px; padding: 4px 11px;
  }
  .poetics-report .report-title { font-size: 28px; font-weight: 300; letter-spacing: -0.02em; line-height: 1.1; margin-bottom: 8px; }
  .poetics-report .report-subtitle { font-size: 12px; font-weight: 300; color: rgba(240,240,238,0.5); margin-bottom: 22px; }
  .poetics-report .rule { border: none; border-top: 0.5px solid rgba(255,255,255,0.07); margin: 14px 0; }
  .poetics-report .section-label {
    font-size: 9px; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase;
    color: rgba(240,240,238,0.28); margin-bottom: 14px; display: flex; align-items: center; gap: 12px;
  }
  .poetics-report .section-label::after { content:''; flex:1; height:0.5px; background: rgba(255,255,255,0.07); }
  .poetics-report .meta-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px 24px; margin-bottom: 18px; }
  .poetics-report .meta-row { display: flex; gap: 16px; padding: 8px 0; border-bottom: 0.5px solid rgba(255,255,255,0.07); }
  .poetics-report .meta-key { font-size: 9px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(240,240,238,0.28); width: 70px; flex-shrink: 0; }
  .poetics-report .meta-val { font-size: 12px; font-weight: 400; color: #F0F0EE; flex: 1; }
  .poetics-report .headline-metric { background: rgba(110,168,254,0.07); border: 0.5px solid rgba(110,168,254,0.25); border-radius: 12px; padding: 26px 28px; margin-bottom: 18px; text-align: center; }
  .poetics-report .hm-label { font-size: 10px; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase; color: #6EA8FE; margin-bottom: 12px; }
  .poetics-report .hm-value { font-size: 64px; font-weight: 300; letter-spacing: -0.03em; color: #F0F0EE; line-height: 1; margin-bottom: 8px; }
  .poetics-report .hm-value-unit { font-size: 18px; color: rgba(240,240,238,0.5); margin-left: 6px; }
  .poetics-report .hm-context { font-size: 12px; font-weight: 300; color: rgba(240,240,238,0.5); }
  .poetics-report .breakdown { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 18px; }
  .poetics-report .bd-card { background: #111116; border: 0.5px solid rgba(255,255,255,0.07); border-radius: 8px; padding: 16px; }
  .poetics-report .bd-value { font-size: 24px; font-weight: 300; color: #6EA8FE; letter-spacing: -0.02em; line-height: 1; margin-bottom: 8px; }
  .poetics-report .bd-label { font-size: 10px; color: rgba(240,240,238,0.5); line-height: 1.5; }
  .poetics-report .op-note { background: #111116; border: 0.5px solid rgba(255,255,255,0.07); border-radius: 8px; padding: 16px 18px; margin-bottom: 18px; }
  .poetics-report .op-note-label { font-size: 9px; font-weight: 500; letter-spacing: 0.14em; text-transform: uppercase; color: #6EA8FE; margin-bottom: 10px; }
  .poetics-report .op-note-body { font-size: 11.5px; font-weight: 300; color: rgba(240,240,238,0.5); line-height: 1.7; white-space: pre-wrap; }
  .poetics-report .footer { position: absolute; bottom: 14mm; left: 16mm; right: 16mm; display: flex; justify-content: space-between; align-items: center; border-top: 0.5px solid rgba(255,255,255,0.07); padding-top: 12px; font-size: 9.5px; color: rgba(240,240,238,0.28); }
  .poetics-report .footer strong { color: rgba(240,240,238,0.5); font-weight: 400; }
</style>
<div class="poetics-report">
  <div class="page">
    <div class="header">
      ${LOGO_SVG}
      <div class="doc-pill">Mini Impact Report</div>
    </div>
    <div class="report-title">${escapeHtml(title)}</div>
    <div class="report-subtitle">${escapeHtml(subtitle)}</div>
    <hr class="rule"/>
    <div class="section-label">01 — Event</div>
    <div class="meta-grid">
      <div class="meta-row"><div class="meta-key">Client</div><div class="meta-val">${escapeHtml(client)}</div></div>
      <div class="meta-row"><div class="meta-key">Venue</div><div class="meta-val">${escapeHtml(venue)}</div></div>
      <div class="meta-row"><div class="meta-key">Date</div><div class="meta-val">${escapeHtml(dateLabel)}</div></div>
      <div class="meta-row"><div class="meta-key">Hours</div><div class="meta-val">${escapeHtml(hours)} h public operation</div></div>
      <div class="meta-row"><div class="meta-key">Package</div><div class="meta-val">${escapeHtml(pkg)}</div></div>
      <div class="meta-row"><div class="meta-key">Stations</div><div class="meta-val">${stations}</div></div>
    </div>
    <div class="section-label">02 — Headline</div>
    <div class="headline-metric">
      <div class="hm-label">Completed Viewings</div>
      <div class="hm-value">${completed}<span class="hm-value-unit">/ ${available} slots</span></div>
      <div class="hm-context">${completed} VR viewings completed across ${escapeHtml(hours)} h of public operation.</div>
    </div>
    <div class="section-label">03 — Breakdown</div>
    <div class="breakdown">
      <div class="bd-card"><div class="bd-value">${fillRate}%</div><div class="bd-label">Fill rate<br/>completed / available slots</div></div>
      <div class="bd-card"><div class="bd-value">${perStation}</div><div class="bd-label">Viewings per station<br/>across the day</div></div>
      <div class="bd-card"><div class="bd-value">${escapeHtml(peak)}</div><div class="bd-label">Peak hour<br/>highest throughput window</div></div>
    </div>
    <div class="section-label">04 — Operational Note</div>
    <div class="op-note">
      <div class="op-note-label">From the floor</div>
      <div class="op-note-body">${escapeHtml(note)}</div>
    </div>
    <div class="footer">
      <span>Poetics · <strong>Connecting people with immersive media</strong></span>
      <span>${escapeHtml(reportDate)} · poeticsvr.com</span>
    </div>
  </div>
</div>`;
}

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function MiniImpactReportDialog({ open, onOpenChange, selectedEvents, eventPodIds, stats }: Props) {
  const orgId = useOrganizationId();
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);

  // Auto-computed values
  const auto = useMemo(() => {
    const stations = eventPodIds.length || 0;
    const hours = hoursOperated(selectedEvents);
    const completed = stats.checkedInCount > 0 ? stats.checkedInCount : stats.filledSlots;
    const available = stats.totalSlots;
    const fillRate = available > 0 ? Math.round((completed / available) * 100) : 0;
    const perStation = stations > 0 ? `~${Math.round(completed / stations)}` : '—';
    const peak = peakHour(stats.guestList);
    return {
      stations, hours, completed, available, fillRate, perStation, peak,
      dateLabel: dateRangeLabel(selectedEvents),
      reportDate: format(new Date(), 'dd MMM yyyy'),
    };
  }, [selectedEvents, eventPodIds, stats]);

  // Editable fields
  const [client, setClient] = useState('');
  const [venue, setVenue] = useState('');
  const [pkg, setPkg] = useState('Standard VR Cinema Pop-up');
  const [note, setNote] = useState('');
  const [title, setTitle] = useState('VR Cinema Pop-up — Event Recap');
  const [subtitle, setSubtitle] = useState('Prepared by Poetics · One-page summary of what we ran on your floor.');

  // Pre-fill client name with org name once
  useEffect(() => {
    if (!open || !orgId || client) return;
    supabase.from('organizations').select('name').eq('id', orgId).maybeSingle().then(({ data }) => {
      if (data?.name && !client) setClient(data.name);
    });
  }, [open, orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleGenerate = async () => {
    setGenerating(true);
    let renderRoot: HTMLDivElement | null = null;
    try {
      const html = buildReportHtml({
        client: client.trim() || '—',
        venue: venue.trim() || '—',
        pkg: pkg.trim() || '—',
        note: note.trim() || '—',
        dateLabel: auto.dateLabel,
        hours: String(auto.hours),
        stations: auto.stations,
        completed: auto.completed,
        available: auto.available,
        fillRate: String(auto.fillRate),
        perStation: auto.perStation,
        peak: auto.peak,
        reportDate: auto.reportDate,
        title: title.trim() || 'Event Recap',
        subtitle: subtitle.trim() || '',
      });

      renderRoot = document.createElement('div');
      renderRoot.setAttribute('aria-hidden', 'true');
      Object.assign(renderRoot.style, {
        position: 'absolute',
        left: '-10000px',
        top: '0',
        width: '210mm',
        pointerEvents: 'none',
      });
      renderRoot.innerHTML = html;
      document.body.appendChild(renderRoot);

      const target = renderRoot.querySelector('.poetics-report') as HTMLElement | null;
      if (!target) {
        throw new Error('Report content failed to render');
      }

      const safeClient = (client || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const safeDate = format(new Date(), 'yyyy-MM-dd');
      const filename = `poetics-impact-${safeClient}-${safeDate}.pdf`;

      // Let the browser lay out the off-screen content before html2canvas measures it.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      // 210mm @ 96dpi ≈ 794px — give html2canvas an explicit window width so
      // mm-based widths inside the report resolve correctly even off-screen.
      const { default: html2pdf } = await import('html2pdf.js');
      await html2pdf()
        .set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: {
            scale: 2,
            backgroundColor: '#09090C',
            useCORS: true,
            windowWidth: 794,
            width: 794,
          },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        } as Record<string, unknown>)
        .from(target)
        .save();

      toast({ title: 'Report generated', description: filename });
      onOpenChange(false);
    } catch (error: unknown) {
      toast({ title: 'Failed to generate PDF', description: getErrorMessage(error, 'Could not generate PDF'), variant: 'destructive' });
    } finally {
      setGenerating(false);
      renderRoot?.remove();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Generate Mini Impact Report</DialogTitle>
          <DialogDescription>
            Fields prefilled from event data are read-only. Complete the client-facing details below, then export as PDF.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">From the system</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <ReadOnly label="Date" value={auto.dateLabel} />
              <ReadOnly label="Hours operated" value={`${auto.hours} h`} />
              <ReadOnly label="Stations" value={String(auto.stations)} />
              <ReadOnly label="Completed viewings" value={String(auto.completed)} />
              <ReadOnly label="Available slots" value={String(auto.available)} />
              <ReadOnly label="Fill rate" value={`${auto.fillRate}%`} />
              <ReadOnly label="Viewings / station" value={auto.perStation} />
              <ReadOnly label="Peak hour" value={auto.peak} />
            </div>
          </section>

          <section className="space-y-3 border-t border-border pt-4">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">You fill in</h3>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="mir-client">Client name</Label>
                <Input id="mir-client" value={client} onChange={(e) => setClient(e.target.value.slice(0, 120))} placeholder="Mediterranean Mall S.A." />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mir-venue">Venue</Label>
                <Input id="mir-venue" value={venue} onChange={(e) => setVenue(e.target.value.slice(0, 160))} placeholder="Mediterranean Mall, Atrium Floor" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mir-pkg">Package</Label>
                <Input id="mir-pkg" value={pkg} onChange={(e) => setPkg(e.target.value.slice(0, 120))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mir-title">Report title</Label>
                <Input id="mir-title" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 120))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mir-subtitle">Subtitle</Label>
                <Input id="mir-subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value.slice(0, 200))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mir-note">Operational note</Label>
                <Textarea
                  id="mir-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 1000))}
                  placeholder="Strong first hour, queue formed by 11:30 and held for ~2 hours. Setup and pack-down on schedule. No technical incidents."
                  rows={5}
                />
                <p className="text-xs text-muted-foreground">{note.length}/1000 · Be honest — explain low fill rates rather than inflate.</p>
              </div>
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={generating}>Cancel</Button>
          <Button onClick={handleGenerate} disabled={generating || !client.trim() || !venue.trim() || !note.trim()}>
            {generating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileDown className="w-4 h-4 mr-2" />}
            Generate PDF
          </Button>
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium text-foreground bg-secondary/40 border border-border rounded px-2.5 py-1.5">{value || '—'}</div>
    </div>
  );
}
