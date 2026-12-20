import { formatCurrency } from '../../utils/format.js';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Always show the last 12 months. Months without collections get a zero bar,
// so the card shows a real graph instead of an empty message.
function buildMonthlySeries(data) {
  const byKey = new Map((data || []).map((item) => [item.month_key, item]));
  const now = new Date();
  const series = [];
  for (let i = 11; i >= 0; i -= 1) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[monthDate.getMonth()]} ${String(monthDate.getFullYear()).slice(-2)}`;
    series.push(
      byKey.get(key) || { month_key: key, month_label: label, revenue: 0, payment_count: 0 }
    );
  }
  return series;
}

export function MonthlyRevenueChart({ data = [], currencySymbol = '₹' }) {
  const series = buildMonthlySeries(data);
  const hasRevenue = series.some((d) => Number(d.revenue || 0) > 0);
  const maxRevenue = Math.max(...series.map((d) => Number(d.revenue || 0)), 1);
  const chartH = 190;

  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
      <div
        className="d-flex align-items-end gap-2 gap-md-3 pt-3 pb-2"
        style={{ height: chartH + 46, minWidth: 460 }}
      >
        {series.map((item) => {
          const val = Number(item.revenue || 0);
          const barH = Math.max(Math.round((val / maxRevenue) * chartH), 8);
          return (
            <div
              key={item.month_key}
              className="flex-grow-1 d-flex flex-column align-items-center justify-content-end h-100"
              style={{ minWidth: 36 }}
              title={
                item.payment_count
                  ? `${item.month_label}: ${formatCurrency(val, currencySymbol)} (${item.payment_count} payments)`
                  : `${item.month_label}: ${formatCurrency(0, currencySymbol)}`
              }
            >
              <div
                className="text-soft tabular-nums mb-1 text-truncate"
                style={{ fontSize: 10.5, maxWidth: '100%' }}
              >
                {val >= 100000
                  ? `${currencySymbol}${(val / 100000).toFixed(1)}L`
                  : formatCurrency(val, currencySymbol)}
              </div>
              <div
                style={{
                  width: '100%',
                  maxWidth: 42,
                  height: barH,
                  borderRadius: '8px 8px 3px 3px',
                  background: '#C9A96E',
                  opacity: 0.9,
                  border: '1px solid rgba(223, 196, 140, 0.5)',
                  transition: 'height 300ms ease, opacity 150ms ease'
                }}
              />
              <div className="text-muted-custom mt-2" style={{ fontSize: 11 }}>
                {item.month_label}
              </div>
            </div>
          );
        })}
      </div>
      </div>
      {!hasRevenue && (
        <div className="text-soft small text-center pb-1">
          No monthly payment collections recorded yet.
        </div>
      )}
    </div>
  );
}

const STATUS_COLORS = {
  Planning: '#A08F73',
  Designing: '#6EA8DC',
  'In Progress': '#C9A96E',
  'On Hold': '#E09F3E',
  Completed: '#30B879'
};

export function ProjectStatusDonut({ breakdown = [], currencySymbol = '₹' }) {
  const total = breakdown.reduce((sum, item) => sum + Number(item.count || 0), 0);

  if (total === 0) {
    return <div className="text-soft small py-4 text-center">No projects available yet.</div>;
  }

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  return (
    <div className="d-flex flex-column flex-sm-row align-items-center gap-4">
      <div className="position-relative flex-shrink-0" style={{ width: 140, height: 140 }}>
        <svg viewBox="0 0 140 140" width="140" height="140" style={{ transform: 'rotate(-90deg)' }}>
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgba(150,120,75,0.16)"
            strokeWidth="16"
          />
          {breakdown.map((item) => {
            const count = Number(item.count || 0);
            const dash = (count / total) * circumference;
            const offset = -accumulated;
            accumulated += dash;
            return (
              <circle
                key={item.status}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={STATUS_COLORS[item.status] || '#C9A96E'}
                strokeWidth="16"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={offset}
              />
            );
          })}
        </svg>
        <div className="position-absolute top-50 start-50 translate-middle text-center">
          <div className="fs-4 fw-bold tabular-nums lh-1">{total}</div>
          <div className="text-muted-custom" style={{ fontSize: 10.5 }}>
            Projects
          </div>
        </div>
      </div>

      <div className="flex-grow-1 w-100 d-flex flex-column gap-2">
        {breakdown.map((item) => {
          const pct = Math.round((Number(item.count || 0) / total) * 100);
          return (
            <div key={item.status} className="d-flex align-items-center justify-content-between gap-2">
              <div className="d-flex align-items-center gap-2">
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: STATUS_COLORS[item.status] || '#C9A96E'
                  }}
                />
                <span className="small text-white">{item.status}</span>
              </div>
              <div className="small tabular-nums text-soft">
                {item.count} ({pct}%) · {formatCurrency(item.value, currencySymbol)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
