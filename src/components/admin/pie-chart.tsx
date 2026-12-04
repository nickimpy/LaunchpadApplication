// Small server-rendered pie chart (plain SVG, no chart library). The legend
// carries every number, so the chart itself is decorative for screen readers.

const COLORS = ["#096e80", "#f27e34", "#516c2e", "#87d6e4", "#f8be99", "#67686a"];

export type Slice = { label: string; count: number; color?: string };

export function PieChart({ title, slices, note }: { title: string; slices: Slice[]; note?: string }) {
  const total = slices.reduce((n, s) => n + s.count, 0);
  // Each slice's start angle, from 12 o'clock, going clockwise.
  const starts = slices.map((_, i) =>
    -Math.PI / 2 + (slices.slice(0, i).reduce((n, s) => n + s.count, 0) / (total || 1)) * 2 * Math.PI,
  );
  const point = (a: number) => `${50 + 48 * Math.cos(a)} ${50 + 48 * Math.sin(a)}`;

  return (
    <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      {total === 0 ? (
        <p className="text-xs">No answers yet.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-6">
          <svg viewBox="0 0 100 100" className="h-32 w-32 shrink-0" aria-hidden="true">
            {slices.map((s, i) => {
              const color = s.color ?? COLORS[i % COLORS.length];
              if (s.count === total) return <circle key={s.label} cx="50" cy="50" r="48" fill={color} />;
              const sweep = (s.count / total) * 2 * Math.PI;
              const d = `M50 50 L${point(starts[i])} A48 48 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(starts[i] + sweep)} Z`;
              return <path key={s.label} d={d} fill={color} stroke="#fff" strokeWidth="1" />;
            })}
          </svg>
          <ul className="space-y-1 text-xs">
            {slices.map((s, i) => (
              <li key={s.label} className="flex items-center gap-3">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-sm"
                  style={{ background: s.color ?? COLORS[i % COLORS.length] }}
                />
                <span>
                  <strong>{s.label}</strong> — {s.count} ({Math.round((s.count / total) * 100)}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {note && <p className="mt-3 text-xs">{note}</p>}
    </section>
  );
}
