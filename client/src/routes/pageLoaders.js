// Single source for lazy page imports, so route loading and prefetching share chunks.
const loaders = {
  dashboard: () => import('../pages/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage })),
  clients: () => import('../pages/ClientsPage.jsx').then((m) => ({ default: m.ClientsPage })),
  clientDetail: () => import('../pages/ClientDetailPage.jsx').then((m) => ({ default: m.ClientDetailPage })),
  projects: () => import('../pages/ProjectsPage.jsx').then((m) => ({ default: m.ProjectsPage })),
  projectWorkspace: () =>
    import('../pages/ProjectWorkspacePage.jsx').then((m) => ({ default: m.ProjectWorkspacePage })),
  gallery: () => import('../pages/GalleryPage.jsx').then((m) => ({ default: m.GalleryPage })),
  plansDesigns: () => import('../pages/PlansDesignsPage.jsx').then((m) => ({ default: m.PlansDesignsPage })),
  suggestions: () =>
    import('../pages/DesignSuggestionsPage.jsx').then((m) => ({ default: m.DesignSuggestionsPage })),
  payments: () => import('../pages/PaymentsPage.jsx').then((m) => ({ default: m.PaymentsPage })),
  reports: () => import('../pages/ReportsPage.jsx').then((m) => ({ default: m.ReportsPage })),
  calendar: () => import('../pages/CalendarPage.jsx').then((m) => ({ default: m.CalendarPage })),
  storage: () =>
    import('../pages/StorageManagerPage.jsx').then((m) => ({ default: m.StorageManagerPage })),
  recycleBin: () => import('../pages/RecycleBinPage.jsx').then((m) => ({ default: m.RecycleBinPage })),
  settings: () => import('../pages/SettingsPage.jsx').then((m) => ({ default: m.SettingsPage }))
};

const ROUTE_PREFETCH = {
  '/dashboard': loaders.dashboard,
  '/clients': loaders.clients,
  '/projects': loaders.projects,
  '/gallery': loaders.gallery,
  '/plans-designs': loaders.plansDesigns,
  '/suggestions': loaders.suggestions,
  '/payments': loaders.payments,
  '/reports': loaders.reports,
  '/calendar': loaders.calendar,
  '/storage': loaders.storage,
  '/recycle-bin': loaders.recycleBin,
  '/settings': loaders.settings
};

const prefetched = new Set();

export function prefetchRoute(path) {
  if (!path) return;
  const slug = `/${String(path).split('?')[0].split('/').filter(Boolean)[0] || 'dashboard'}`;
  const loader = ROUTE_PREFETCH[slug];
  if (!loader || prefetched.has(slug)) return;
  prefetched.add(slug);
  Promise.resolve()
    .then(loader)
    .catch(() => {
      prefetched.delete(slug);
    });
}

export function prefetchCommonRoutes() {
  const slugs = [
    '/clients',
    '/projects',
    '/gallery',
    '/plans-designs',
    '/suggestions',
    '/payments',
    '/reports',
    '/calendar',
    '/storage',
    '/recycle-bin',
    '/settings'
  ];
  const run = () => {
    slugs.forEach(prefetchRoute);
    ['clientDetail', 'projectWorkspace'].forEach((key) => {
      if (prefetched.has(key)) return;
      prefetched.add(key);
      Promise.resolve()
        .then(loaders[key])
        .catch(() => prefetched.delete(key));
    });
  };
  if (typeof window === 'undefined') return;
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: 2500 });
  } else {
    setTimeout(run, 400);
  }
}

export { loaders as pageLoaders };
