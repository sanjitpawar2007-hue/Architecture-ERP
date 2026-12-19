export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }) {
  return (
    <div className="lux-card p-5 text-center my-2">
      {Icon && (
        <div
          className="mx-auto mb-3 d-flex align-items-center justify-content-center"
          style={{
            width: 54,
            height: 54,
            borderRadius: 14,
            background: 'rgba(201, 169, 110, 0.1)',
            border: '1px solid rgba(201, 169, 110, 0.25)',
            color: '#c9a96e'
          }}
        >
          <Icon size={24} strokeWidth={1.7} />
        </div>
      )}
      <h6 className="fw-semibold mb-1">{title}</h6>
      {description && (
        <p className="text-soft small mx-auto mb-3" style={{ maxWidth: 420 }}>
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <button type="button" className="btn btn-gold btn-sm px-3" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
