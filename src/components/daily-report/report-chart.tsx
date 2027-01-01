import React from 'react';
import { clsx } from 'clsx';
import { periodLabel, periodTick, REPORT_KEY_LABELS, reportUnit, sumReport, type ReportRow, type ReportView } from '@/lib/daily-report';

/** Biru dan teal sama dengan Dashboard: biru untuk barang datang, teal untuk QC. `running` untuk periode yang belum selesai. */
const FLOW = [
  { key: 'inbound', color: 'bg-[#0A66C2]', running: 'bg-[#91BAE4]' },
  { key: 'doneQc', color: 'bg-[#0D9488]', running: 'bg-[#92CFC9]' },
  { key: 'outbound', color: 'bg-[#EA580C]', running: 'bg-[#F6B492]' },
] as const;
const SERIES = [...FLOW, { key: 'stock', color: 'bg-[#7C3AED]' }] as const;

const count = new Intl.NumberFormat('id-ID');
/** Label sumbu yang masih muat berjajar. */
const MAX_TICK_LABELS = 12;
/** Di atas ini grafiknya bisa digeser, dan batangnya tidak lagi menjadi perhentian tombol Tab. */
const MAX_FOCUSABLE = 31;
const MIN_BAND_PX = 20;
const FLOW_HEIGHT = 'h-44';
const STOCK_HEIGHT = 'h-24';
/** Tempat judul grafik stok, di antara kedua grafik. */
const STOCK_GAP = 'mt-16';

/** Angka sumbu yang bulat, dari 0 sampai sedikit di atas nilai terbesar. */
function axisTicks(max: number, maxIntervals: number): number[] {
  const target = Math.max(max, 1);
  const power = 10 ** Math.floor(Math.log10(target / maxIntervals));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= target / maxIntervals)!);
  return Array.from({ length: Math.ceil(target / step) + 1 }, (_, i) => i * step);
}

const percent = (value: number, ticks: number[]) => `${(value / ticks[ticks.length - 1]) * 100}%`;

const Gridlines = ({ ticks, className }: { ticks: number[]; className: string }) => (
  <div aria-hidden className={clsx('relative border-b border-[#C3C5D3]', className)}>
    {ticks.slice(1).map((tick) => (
      <span key={tick} className="absolute inset-x-0 h-px bg-[#E7E8EE]" style={{ bottom: percent(tick, ticks) }} />
    ))}
  </div>
);

const AxisLabels = ({ ticks, className }: { ticks: number[]; className: string }) => (
  <div aria-hidden className={clsx('relative', className)}>
    {/* Menentukan lebar kolomnya, karena angka lain diposisikan absolut. */}
    <span className="invisible">{count.format(ticks[ticks.length - 1])}</span>
    {ticks.map((tick) => (
      <span key={tick} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: percent(tick, ticks) }}>
        {count.format(tick)}
      </span>
    ))}
  </div>
);

/** Judul grafik dengan kesimpulannya. */
const Heading = ({ title, children }: { title: string; children: string }) => (
  <span className="flex flex-wrap items-baseline gap-x-3">
    <span className="font-(family-name:--font-report-heading) text-lg font-semibold text-[#191C1E]">{title}</span>
    <span className="text-[13px] text-[#434655]">{children}</span>
  </span>
);

/**
 * Barang masuk dan keluar per periode, dan di bawahnya stok di akhir periode yang sama. Dipisah karena stok bisa
 * jauh lebih besar dari barang yang bergerak. Angka lengkapnya ada di tabel di bawahnya.
 */
export function ReportChart({ view, rows }: { view: ReportView; rows: ReportRow[] }) {
  const flowTicks = axisTicks(Math.max(...rows.flatMap((r) => FLOW.map((s) => r.entries[s.key].length))), 5);
  const stockTicks = axisTicks(Math.max(...rows.map((r) => r.entries.stock.length)), 3);
  const labelEvery = Math.ceil(rows.length / MAX_TICK_LABELS);
  const totals = sumReport(rows);
  const [firstStock, lastStock] = [rows[0], rows[rows.length - 1]].map((r) => count.format(r.entries.stock.length));

  return (
    <figure className="rounded-2xl border border-[#E1E2EB] bg-white p-5 @xl:p-6">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Heading title="Masuk dan keluar">{`${count.format(totals.inbound)} paket masuk, ${count.format(totals.outbound)} RMA keluar`}</Heading>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#434655]">
          {FLOW.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={clsx('w-2.5 h-2.5 rounded-xs', s.color)} />
              {REPORT_KEY_LABELS[s.key]} ({reportUnit(s.key)})
            </span>
          ))}
          {rows.some((r) => r.period.running) && <span>Warna muda: masih berjalan</span>}
        </span>
      </figcaption>

      {/* Urutan terbalik supaya rentang yang panjang terbuka di periode terbaru, bukan yang paling lama. */}
      <div className="mt-4 flex flex-row-reverse overflow-x-auto pt-2">
        <div className="grow shrink-0 basis-0 pr-4" style={{ minWidth: rows.length * MIN_BAND_PX }}>
          <div className="relative">
            <Gridlines ticks={flowTicks} className={FLOW_HEIGHT} />
            <Gridlines ticks={stockTicks} className={clsx(STOCK_GAP, STOCK_HEIGHT)} />
            <ol aria-label="Barang masuk, keluar, dan stok per periode" className="absolute inset-0 flex">
              {rows.map((row, i) => {
                const label = periodLabel(view, row.period);
                const values = SERIES.map((s) => ({ ...s, name: REPORT_KEY_LABELS[s.key], value: row.entries[s.key].length, unit: reportUnit(s.key) }));
                return (
                  <li
                    key={row.period.date}
                    tabIndex={rows.length <= MAX_FOCUSABLE ? 0 : undefined}
                    aria-label={`${label}: ${values.map((v) => `${v.name} ${count.format(v.value)} ${v.unit}`).join(', ')}`}
                    className="group relative min-w-0 flex-1 hover:bg-[#F2F4F6] focus-visible:bg-[#F2F4F6] focus-visible:outline-none"
                  >
                    <div aria-hidden className={clsx('flex items-end justify-center gap-0.5 px-0.5', FLOW_HEIGHT)}>
                      {FLOW.map((s) => (
                        <span
                          key={s.key}
                          className={clsx('w-full max-w-6 rounded-t-sm', row.period.running ? s.running : s.color)}
                          style={{ height: percent(row.entries[s.key].length, flowTicks) }}
                        />
                      ))}
                    </div>
                    <div aria-hidden className={clsx('flex items-end', STOCK_GAP, STOCK_HEIGHT)}>
                      <span
                        className={clsx('w-full border-t-2', row.period.running ? 'border-[#C4A6F7] bg-[#7C3AED]/5' : 'border-[#7C3AED] bg-[#7C3AED]/12')}
                        style={{ height: percent(row.entries.stock.length, stockTicks) }}
                      />
                    </div>
                    <span
                      aria-hidden
                      className="pointer-events-none absolute top-0 z-10 hidden group-hover:block group-focus-visible:block rounded-xl border border-[#E1E2EB] bg-white px-3 py-2 text-xs whitespace-nowrap shadow-md"
                      style={{ [i < rows.length / 2 ? 'left' : 'right']: 'calc(50% + 2.75rem)' }}
                    >
                      <span className="block text-[#434655]">{label}</span>
                      {values.map((v) => (
                        <span key={v.key} className="mt-1 flex items-center gap-2">
                          <span className={clsx('w-3 h-0.5 rounded-full', v.color)} />
                          <strong className="tabular-nums">{count.format(v.value)}</strong>
                          <span className="text-[#434655]">{v.unit} · {v.name}</span>
                        </span>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
          <div aria-hidden className="mt-2 flex h-4 text-xs text-[#434655]">
            {rows.map((row, i) => (
              <span key={row.period.date} className="min-w-0 flex-1 flex justify-center whitespace-nowrap">
                {(rows.length - 1 - i) % labelEvery === 0 && periodTick(view, row.period)}
              </span>
            ))}
          </div>
        </div>
        {/* Menutupi batang, garis skala, dan label yang tergeser ke bawahnya. Bayangannya menutup sela tipis di tepi kiri. */}
        <div className="sticky left-0 z-20 -mt-2 shrink-0 bg-white pt-2 pr-2 text-right text-xs text-[#434655] tabular-nums shadow-[-1px_0_#fff]">
          <AxisLabels ticks={flowTicks} className={FLOW_HEIGHT} />
          <div className={clsx('relative', STOCK_GAP)}>
            <div className="absolute bottom-full left-0 mb-3 w-max">
              <Heading title="Stok di Stock Control">{rows.length > 1 ? `dari ${firstStock} jadi ${lastStock} barang` : `${lastStock} barang`}</Heading>
            </div>
            <AxisLabels ticks={stockTicks} className={STOCK_HEIGHT} />
          </div>
        </div>
      </div>
    </figure>
  );
}
