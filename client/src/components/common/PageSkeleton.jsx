// Content-only skeleton shown inside the layout while a lazy page chunk loads.
// The sidebar, topbar and wallpaper stay mounted.
export function PageSkeleton() {
  return (
    <div className="d-flex flex-column gap-4" aria-busy="true" aria-label="Loading page content">
      <div className="lux-card p-3 p-md-4 d-flex flex-wrap align-items-center justify-content-between gap-3">
        <div className="d-flex align-items-center gap-2 flex-grow-1">
          <div className="lux-skeleton lux-skeleton-line" style={{ width: '38%', maxWidth: 340 }} />
        </div>
        <div className="lux-skeleton lux-skeleton-pill" style={{ width: 130, height: 34 }} />
      </div>
      <div className="row g-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="col-12 col-sm-6 col-xl-3">
            <div className="lux-card p-3 p-md-4">
              <div className="lux-skeleton lux-skeleton-line mb-2" style={{ width: '55%' }} />
              <div className="lux-skeleton lux-skeleton-line mb-2" style={{ width: '70%', height: 22 }} />
              <div className="lux-skeleton lux-skeleton-line" style={{ width: '40%' }} />
            </div>
          </div>
        ))}
      </div>
      <div className="lux-card p-3 p-md-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="d-flex align-items-center gap-3 py-2">
            <div className="lux-skeleton lux-skeleton-line" style={{ width: '22%' }} />
            <div className="lux-skeleton lux-skeleton-line" style={{ width: '30%' }} />
            <div className="lux-skeleton lux-skeleton-line" style={{ width: '18%' }} />
            <div className="lux-skeleton lux-skeleton-line ms-auto" style={{ width: '12%' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
