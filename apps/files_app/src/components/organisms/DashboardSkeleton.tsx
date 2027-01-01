export function DashboardSkeleton() {
  return <div className="admin-dashboard-loading" aria-label="Loading dashboard" role="status">
    <div className="admin-dashboard-loading-top">
      <span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--crumb" />
      <div className="admin-dashboard-loading-title"><span className="admin-dashboard-skeleton-avatar" /><span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--heading" /></div>
      <div className="admin-dashboard-loading-row"><span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--section" /><span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--button" /></div>
    </div>
    <div className="admin-dashboard-skeleton-tiles">{Array.from({ length: 4 }, (_, index) => <section key={index} className="admin-dashboard-skeleton-tile" aria-hidden="true">
      <div className="admin-dashboard-skeleton-grid"><span /><span /><span /><span /></div>
      <span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--title" /><span className="admin-dashboard-skeleton-line admin-dashboard-skeleton-line--meta" />
    </section>)}</div>
  </div>;
}
