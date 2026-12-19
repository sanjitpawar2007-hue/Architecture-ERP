export function StatCard({ label, value, subtitle, icon: Icon, accent = 'gold', onClick }) {
  const iconColors = {
    gold: { color: '#c9a96e', bg: 'rgba(201, 169, 110, 0.14)', border: 'rgba(201, 169, 110, 0.25)' },
    green: { color: '#30b879', bg: 'rgba(48, 184, 121, 0.14)', border: 'rgba(48, 184, 121, 0.25)' },
    amber: { color: '#e09f3e', bg: 'rgba(224, 159, 62, 0.14)', border: 'rgba(224, 159, 62, 0.25)' },
    blue: { color: '#6ea8dc', bg: 'rgba(110, 168, 220, 0.14)', border: 'rgba(110, 168, 220, 0.25)' }
  };
  const palette = iconColors[accent] || iconColors.gold;

  return (
    <div
      className={`lux-card p-3 p-md-4 h-100 ${onClick ? 'lux-card-interactive' : ''}`}
      onClick={onClick}
      style={onClick ? { cursor: 'pointer' } : undefined}
    >
      <div className="d-flex align-items-start justify-content-between gap-3">
        <div className="min-w-0">
          <div className="text-soft small fw-medium mb-2">{label}</div>
          <div className="fs-3 fw-bold tabular-nums text-white lh-1 mb-2">{value}</div>
          {subtitle && <div className="text-muted-custom" style={{ fontSize: 12 }}>{subtitle}</div>}
        </div>
        {Icon && (
          <div
            className="d-flex align-items-center justify-content-center flex-shrink-0"
            style={{
              width: 42,
              height: 42,
              borderRadius: 11,
              background: palette.bg,
              border: `1px solid ${palette.border}`,
              color: palette.color
            }}
          >
            <Icon size={20} strokeWidth={1.8} />
          </div>
        )}
      </div>
    </div>
  );
}
