import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  Compass,
  CreditCard,
  FileText,
  FolderKanban,
  HardDrive,
  Images,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  PenTool,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { ClientFormModal } from '../components/clients/ClientFormModal.jsx';
import { PageSkeleton } from '../components/common/PageSkeleton.jsx';
import { prefetchCommonRoutes, prefetchRoute } from '../routes/pageLoaders.js';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/gallery', label: 'Gallery', icon: Images },
  { to: '/plans-designs', label: 'Plans & Designs', icon: PenTool },
  { to: '/suggestions', label: 'Design Suggestions', icon: Lightbulb },
  { to: '/payments', label: 'Payments', icon: CreditCard },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/storage', label: 'Storage & Backup', icon: HardDrive },
  { to: '/recycle-bin', label: 'Recycle Bin', icon: Trash2 },
  { to: '/settings', label: 'Settings', icon: Settings }
];

const ROUTE_TITLES = [
  { prefix: '/dashboard', title: 'Studio Overview', subtitle: 'Practice pulse & active commissions' },
  { prefix: '/clients/', title: 'Client Dossier', subtitle: 'Client profile, projects & ledger' },
  { prefix: '/clients', title: 'Clients', subtitle: 'Manage studio clients & workspaces' },
  { prefix: '/projects/', title: 'Project Workspace', subtitle: 'Isolated folders, drawings & milestones' },
  { prefix: '/projects', title: 'Projects', subtitle: 'Architectural commissions & progress' },
  { prefix: '/gallery', title: 'Smart Gallery', subtitle: 'Searchable visual library, tags & revisions' },
  { prefix: '/plans-designs', title: 'Plans & Designs', subtitle: '2D floor plans, elevations, sections & PDFs' },
  { prefix: '/suggestions', title: 'Design Suggestions', subtitle: 'Curated inspiration library & client shortlists' },
  { prefix: '/payments', title: 'Payments & Billing', subtitle: 'Fee collections, pending balances & invoices' },
  { prefix: '/reports', title: 'Reports & Analytics', subtitle: 'Revenue metrics & project completion insights' },
  { prefix: '/calendar', title: 'Calendar & Reminders', subtitle: 'Schedules, deadlines, milestones & reminders' },
  { prefix: '/storage', title: 'Storage Manager', subtitle: 'Capacity analytics, duplicates & verified backups' },
  { prefix: '/recycle-bin', title: 'Recycle Bin', subtitle: 'Recover deleted drawings, photos & files' },
  { prefix: '/settings', title: 'Studio Settings', subtitle: 'Architect profile, firm details & team access' }
];

export function AppLayout() {
  const { user, studio, permissions, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const scrollPositionsRef = useRef(new Map());
  const searchAbortRef = useRef(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState(() => api.peek.notifications()?.notifications || []);
  const [unreadCount, setUnreadCount] = useState(() => Number(api.peek.notifications()?.unreadCount || 0));
  const [quickClientModal, setQuickClientModal] = useState(false);
  const searchRef = useRef(null);
  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const toolbarRef = useRef(null);
  const toolbarWrapRef = useRef(null);
  const toolbarHideTimerRef = useRef(null);
  const toolbarHoverRef = useRef(false);
  const toolbarInteractingRef = useRef(false);
  const toolbarLockedRef = useRef(false);
  const toolbarWasLockedRef = useRef(false);
  const toolbarOpenRef = useRef(false);
  const [toolbarOpen, setToolbarOpen] = useState(false);
  const [studioCardOpen, setStudioCardOpen] = useState(false);
  const studioCardRef = useRef(null);
  const studioCardTimerRef = useRef(null);
  toolbarOpenRef.current = toolbarOpen;

  const openStudioCard = () => {
    if (studioCardTimerRef.current) {
      clearTimeout(studioCardTimerRef.current);
      studioCardTimerRef.current = null;
    }
    setStudioCardOpen(true);
  };

  const scheduleStudioCardClose = () => {
    if (studioCardTimerRef.current) clearTimeout(studioCardTimerRef.current);
    studioCardTimerRef.current = setTimeout(() => {
      studioCardTimerRef.current = null;
      const active = document.activeElement;
      if (studioCardRef.current && active && studioCardRef.current.contains(active)) return;
      setStudioCardOpen(false);
    }, 1200);
  };

  useEffect(() => () => {
    if (studioCardTimerRef.current) clearTimeout(studioCardTimerRef.current);
  }, []);
  toolbarLockedRef.current = Boolean(searchOpen || notifOpen || profileMenuOpen || quickClientModal);

  const clearToolbarHideTimer = () => {
    if (toolbarHideTimerRef.current) {
      clearTimeout(toolbarHideTimerRef.current);
      toolbarHideTimerRef.current = null;
    }
  };

  const isToolbarFocusInside = () => {
    const active = document.activeElement;
    return Boolean(toolbarRef.current && active && toolbarRef.current.contains(active));
  };

  const showToolbar = () => {
    clearToolbarHideTimer();
    if (!toolbarOpenRef.current) {
      toolbarOpenRef.current = true;
      setToolbarOpen(true);
    }
  };

  const hideToolbarIfIdle = () => {
    if (toolbarHoverRef.current || toolbarInteractingRef.current) return;
    if (toolbarLockedRef.current || isToolbarFocusInside()) return;
    toolbarOpenRef.current = false;
    setToolbarOpen(false);
  };

  const scheduleToolbarHide = () => {
    clearToolbarHideTimer();
    toolbarHideTimerRef.current = setTimeout(hideToolbarIfIdle, 1700);
  };

  useEffect(() => {
    const endInteraction = () => {
      if (!toolbarInteractingRef.current) return;
      toolbarInteractingRef.current = false;
      if (
        toolbarOpenRef.current &&
        !toolbarHoverRef.current &&
        !toolbarLockedRef.current &&
        !isToolbarFocusInside()
      ) {
        scheduleToolbarHide();
      }
    };
    document.addEventListener('pointerup', endInteraction);
    document.addEventListener('pointercancel', endInteraction);
    return () => {
      document.removeEventListener('pointerup', endInteraction);
      document.removeEventListener('pointercancel', endInteraction);
      if (toolbarHideTimerRef.current) clearTimeout(toolbarHideTimerRef.current);
    };
  }, []);

  // If a dropdown or panel closes after the cursor has left, restart the hide timer.
  useEffect(() => {
    const locked = toolbarLockedRef.current;
    if (
      toolbarWasLockedRef.current &&
      !locked &&
      toolbarOpen &&
      !toolbarHoverRef.current &&
      !toolbarInteractingRef.current &&
      !isToolbarFocusInside()
    ) {
      scheduleToolbarHide();
    }
    toolbarWasLockedRef.current = locked;
  });

  useEffect(() => {
    let rafId = null;
    const syncScroll = () => {
      rafId = null;
      const next = window.scrollY > 12;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncScroll);
    };
    syncScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Prefetch the most-used page chunks when the browser is idle.
  useEffect(() => {
    prefetchCommonRoutes();
  }, []);

  // Keep scroll position per history entry: new pages start at the top, Back restores.
  useEffect(() => {
    const key = location.key || location.pathname;
    const action = window.history.state?.idx;
    if (typeof action === 'number' && action > 0 && scrollPositionsRef.current.has(key)) {
      window.scrollTo(0, scrollPositionsRef.current.get(key));
    } else if (location.pathname) {
      window.scrollTo(0, 0);
    }
    return () => {
      scrollPositionsRef.current.set(key, window.scrollY);
    };
  }, [location.key, location.pathname]);

  useEffect(() => {
    let active = true;
    api.reminders
      .notifications()
      .then((res) => {
        if (!active) return;
        setNotifications(res?.notifications || []);
        setUnreadCount(Number(res?.unreadCount || 0));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    const handleOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useEffect(() => {
    setNotifOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  const pageMeta =
    ROUTE_TITLES.find((r) => location.pathname.startsWith(r.prefix)) || ROUTE_TITLES[0];

  useEffect(() => {
    setSidebarOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    if (q.length < 2) {
      setSearchResults(null);
      return undefined;
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const timer = setTimeout(async () => {
      try {
        const res = await api.dashboard.search(q, controller.signal);
        if (controller.signal.aborted) return;
        setSearchResults(res);
        setSearchOpen(true);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setSearchResults(null);
      }
    }, 240);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  useEffect(() => () => {
    if (searchAbortRef.current) searchAbortRef.current.abort();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const pageSlug = location.pathname.split('/').filter(Boolean)[0] || 'dashboard';

  return (
    <div className="archi-shell marble-dashboard-bg" data-page={pageSlug}>
      {sidebarOpen && (
        <div className="sidebar-backdrop d-lg-none no-print" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar stays mounted on every route */}
      <aside className={`archi-sidebar marble-sidebar no-print ${sidebarOpen ? 'open' : ''}`}>
        <div className="archi-brand justify-content-between">
          <Link
            to="/dashboard"
            className="archi-brand-link d-flex align-items-center gap-2 min-w-0 text-decoration-none"
            onClick={() => setSidebarOpen(false)}
          >
            <img
              src={pageSlug === 'dashboard' ? '/shivakar-logo-dashboard.png' : '/shivakar-logo.webp'}
              alt="Shivakar Architects"
              style={{ height: 54, width: 'auto', borderRadius: 8, objectFit: 'contain' }}
            />
          </Link>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0 d-lg-none"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="archi-nav">
          <div className="archi-nav-label">Practice Workspace</div>
          {NAV_ITEMS.slice(0, 6).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => `archi-nav-item ${isActive ? 'active' : ''}`}
                onMouseEnter={() => prefetchRoute(item.to)}
                onFocus={() => prefetchRoute(item.to)}
                onPointerDown={() => prefetchRoute(item.to)}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          <div className="archi-nav-label mt-2">Operations & Finance</div>
          {NAV_ITEMS.slice(6)
            .filter((item) => item.to !== '/payments' || permissions?.canAccessFinancials)
            .map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => `archi-nav-item ${isActive ? 'active' : ''}`}
                  onMouseEnter={() => prefetchRoute(item.to)}
                  onFocus={() => prefetchRoute(item.to)}
                  onPointerDown={() => prefetchRoute(item.to)}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
        </nav>

        <div
          ref={studioCardRef}
          className={`p-3 border-top archi-sidebar-profile-wrap ${studioCardOpen ? 'is-open' : ''}`}
          style={{ borderColor: 'rgba(150,120,75,0.16)' }}
          onMouseEnter={openStudioCard}
          onMouseLeave={scheduleStudioCardClose}
          onFocusCapture={openStudioCard}
          onBlurCapture={(event) => {
            if (event.relatedTarget && studioCardRef.current?.contains(event.relatedTarget)) return;
            scheduleStudioCardClose();
          }}
        >
          <button
            type="button"
            className="archi-sidebar-profile-handle"
            aria-label="Show account card"
            aria-expanded={studioCardOpen}
            onClick={openStudioCard}
          >
            <span className="archi-toolbar-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>
          <div className="lux-surface p-2 d-flex align-items-center justify-content-between gap-2 archi-sidebar-profile-card">
            <div className="d-flex align-items-center gap-2 min-w-0">
              <div className="avatar-badge">{user?.avatar_initials || 'AR'}</div>
              <div className="min-w-0">
                <div className="small fw-semibold text-white text-truncate">{user?.full_name}</div>
                <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                  {user?.role}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm p-2 text-soft border-0"
              onClick={handleLogout}
              title="Sign Out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="archi-main-wrapper">
        <header className={`archi-topbar no-print ${isScrolled ? 'scrolled' : ''}`}>
          <div className="d-flex align-items-center gap-3 min-w-0">
            <button
              type="button"
              className="btn btn-graphite btn-sm p-2 d-lg-none"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <Link to="/dashboard" className="d-flex align-items-center text-decoration-none flex-shrink-0">
              <img
                src="/shivakar-logo-dashboard.png"
                alt="Shivakar Architects"
                style={{ height: 34, width: 'auto', borderRadius: 6, objectFit: 'contain' }}
              />
            </Link>
            <div className="min-w-0">
              <h5 className="mb-0 fw-semibold text-truncate">{pageMeta.title}</h5>
              <div className="text-muted-custom d-none d-sm-block text-truncate" style={{ fontSize: 11.5 }}>
                {pageMeta.subtitle}
              </div>
            </div>
          </div>

          {/* Global Search & Actions: auto-hide toolbar, invisible top-right trigger zone */}
          <div
            ref={toolbarWrapRef}
            className={`archi-toolbar-wrap ${toolbarOpen ? 'is-open' : ''}`}
            onMouseEnter={() => {
              toolbarHoverRef.current = true;
              showToolbar();
            }}
            onMouseLeave={() => {
              toolbarHoverRef.current = false;
              scheduleToolbarHide();
            }}
            onFocusCapture={showToolbar}
            onBlurCapture={(event) => {
              if (event.relatedTarget && toolbarWrapRef.current?.contains(event.relatedTarget)) return;
              scheduleToolbarHide();
            }}
            onPointerDown={() => {
              toolbarInteractingRef.current = true;
            }}
          >
            <button
              type="button"
              className="archi-toolbar-handle"
              aria-label="Show toolbar"
              aria-expanded={toolbarOpen}
              onClick={showToolbar}
            >
              <span className="archi-toolbar-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
            <div ref={toolbarRef} className="archi-toolbar-actions d-flex align-items-center gap-2 gap-md-3">
            <div ref={searchRef} className="archi-topbar-search position-relative d-none d-md-block" style={{ width: 290 }}>
              <Search
                size={15}
                className="position-absolute top-50 translate-middle-y text-muted-custom"
                style={{ left: 12, pointerEvents: 'none' }}
              />
              <input
                type="text"
                className="form-control ps-5 pe-4 py-2"
                placeholder="Search clients, projects, drawings..."
                value={searchQuery}
                onFocus={() => searchResults && setSearchOpen(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="btn btn-sm p-1 border-0 text-muted-custom position-absolute top-50 translate-middle-y"
                  style={{ right: 6 }}
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults(null);
                    setSearchOpen(false);
                  }}
                >
                  <X size={13} />
                </button>
              )}

              {searchOpen && searchResults && (
                <div
                  className="position-absolute end-0 mt-2 lux-card p-2"
                  style={{ width: 380, zIndex: 1050, maxHeight: 420, overflowY: 'auto' }}
                >
                  {!searchResults.clients.length &&
                    !searchResults.projects.length &&
                    !searchResults.files.length && (
                      <div className="p-3 text-center text-soft small">
                        No matches for "{searchQuery}"
                      </div>
                    )}

                  {searchResults.clients.length > 0 && (
                    <div className="mb-2">
                      <div className="px-2 py-1 text-gold fw-semibold" style={{ fontSize: 10.5 }}>
                        CLIENTS
                      </div>
                      {searchResults.clients.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="folder-pill-btn"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                            navigate(`/clients/${c.id}`);
                          }}
                        >
                          <span className="text-truncate text-white">{c.full_name}</span>
                          <span className="text-muted-custom small">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.projects.length > 0 && (
                    <div className="mb-2">
                      <div className="px-2 py-1 text-gold fw-semibold" style={{ fontSize: 10.5 }}>
                        PROJECTS
                      </div>
                      {searchResults.projects.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="folder-pill-btn"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                            navigate(`/projects/${p.id}`);
                          }}
                        >
                          <span className="text-truncate text-white">{p.name}</span>
                          <span className="text-muted-custom small">{p.client_name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.files.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-gold fw-semibold" style={{ fontSize: 10.5 }}>
                        PROJECT FILES
                      </div>
                      {searchResults.files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="folder-pill-btn"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                            navigate(`/projects/${f.project_id}?folder=${f.folder_id}`);
                          }}
                        >
                          <span className="d-flex align-items-center gap-2 text-truncate text-white">
                            <FileText size={13} className="text-gold flex-shrink-0" />
                            <span className="text-truncate">{f.original_name}</span>
                          </span>
                          <span className="text-muted-custom small">{f.project_name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn btn-gold btn-sm d-inline-flex align-items-center gap-2 py-2 px-3"
              onClick={() => setQuickClientModal(true)}
            >
              <UserPlus size={15} />
              <span className="d-none sm-inline d-sm-inline">New Client</span>
            </button>

            <div ref={notifRef} className="position-relative">
              <button
                type="button"
                className="btn archi-icon-btn"
                aria-label="Studio notifications"
                aria-expanded={notifOpen}
                onClick={() => {
                  setProfileMenuOpen(false);
                  setNotifOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      api.reminders
                        .notifications()
                        .then((res) => {
                          setNotifications(res?.notifications || []);
                          setUnreadCount(Number(res?.unreadCount || 0));
                        })
                        .catch(() => {});
                    }
                    return next;
                  });
                }}
              >
                <Bell size={16} />
                {unreadCount > 0 && <span className="archi-notif-dot" />}
              </button>

              {notifOpen && (
                <div
                  className="archi-card archi-card-elevated position-absolute end-0 mt-2 p-2"
                  style={{ width: 320, zIndex: 1040, borderRadius: 12 }}
                >
                  <div className="d-flex align-items-center justify-content-between px-2 py-1 border-bottom border-secondary border-opacity-25">
                    <span className="small fw-semibold text-white">
                      Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                    </span>
                    <div className="d-flex align-items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm p-0 text-soft border-0"
                          style={{ fontSize: 11 }}
                          onClick={() => {
                            api.reminders.markAllNotificationsRead().then(() => {
                              setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                              setUnreadCount(0);
                            }).catch(() => {});
                          }}
                        >
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm p-0 text-gold border-0"
                        style={{ fontSize: 11.5 }}
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/calendar');
                        }}
                      >
                        Calendar
                      </button>
                    </div>
                  </div>
                  <div className="mt-1" style={{ maxHeight: 280, overflowY: 'auto' }}>
                    {notifications.length === 0 ? (
                      <div className="px-2 py-3 text-center text-muted-custom small">
                        All reminders &amp; milestones are clear.
                      </div>
                    ) : (
                      notifications.slice(0, 8).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="w-100 text-start btn btn-sm border-0 p-2 rounded-2 d-flex flex-column gap-1"
                          style={{ opacity: item.is_read ? 0.68 : 1 }}
                          onClick={() => {
                            setNotifOpen(false);
                            if (!item.is_read) {
                              api.reminders.markNotificationRead(item.id).catch(() => {});
                              setUnreadCount((c) => Math.max(c - 1, 0));
                            }
                            if (item.project_id) navigate(`/projects/${item.project_id}`);
                            else navigate('/calendar');
                          }}
                        >
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small fw-medium text-white text-truncate">{item.title}</span>
                            <span
                              className="flex-shrink-0"
                              style={{
                                fontSize: 10.5,
                                color: item.severity === 'urgent' ? '#f29f9f' : '#D8B875'
                              }}
                            >
                              {item.is_read ? 'Read' : 'New'}
                            </span>
                          </div>
                          <span className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                            {item.message}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div ref={profileRef} className="position-relative">
              <button
                type="button"
                className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-2 py-1 px-2"
                aria-label="Account menu"
                aria-expanded={profileMenuOpen}
                onClick={() => {
                  setNotifOpen(false);
                  setProfileMenuOpen((prev) => !prev);
                }}
              >
                <span
                  className="d-inline-flex align-items-center justify-content-center rounded-circle fw-semibold"
                  style={{
                    width: 26,
                    height: 26,
                    fontSize: 11.5,
                    background: 'rgba(216, 184, 117, 0.16)',
                    color: '#D8B875',
                    border: '1px solid rgba(201, 164, 92, 0.45)'
                  }}
                >
                  {(user?.full_name || studio?.firm_name || 'A')
                    .trim()
                    .charAt(0)
                    .toUpperCase()}
                </span>
                <ChevronDown size={13} className="text-muted-custom d-none d-sm-inline" />
              </button>

              {profileMenuOpen && (
                <div
                  className="archi-card archi-card-elevated position-absolute end-0 mt-2 p-2"
                  style={{ width: 225, zIndex: 1040, borderRadius: 12 }}
                >
                  <div className="px-2 py-2 border-bottom border-secondary border-opacity-25">
                    <div className="small fw-semibold text-white text-truncate">
                      {user?.full_name || 'Principal Architect'}
                    </div>
                    <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                      {user?.email || studio?.firm_name || 'Studio Workspace'}
                    </div>
                  </div>
                  <div className="d-grid gap-1 mt-1">
                    <button
                      type="button"
                      className="btn btn-sm border-0 text-start text-soft d-flex align-items-center gap-2 px-2 py-2"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigate('/settings');
                      }}
                    >
                      <Settings size={14} className="text-gold" />
                      <span>Firm &amp; Profile Settings</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-danger btn-sm border-0 text-start d-flex align-items-center gap-2 px-2 py-2"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        handleLogout();
                      }}
                    >
                      <LogOut size={14} />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
        </header>

        <main className="archi-content">
          {user && user.email_verified === false && (
            <div
              className="lux-surface px-3 py-2 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2 no-print"
              style={{ borderColor: 'rgba(214, 180, 119, 0.35)' }}
            >
              <div className="small text-soft">
                <span className="text-gold fw-semibold">Verify your work email:</span>{' '}
                Confirm <span className="text-white">{user.email}</span> to enable email security alerts &amp; password recovery.
              </div>
              <button
                type="button"
                className="btn btn-gold-outline btn-sm py-1"
                disabled={resendingVerification}
                onClick={async () => {
                  setResendingVerification(true);
                  try {
                    const res = await api.auth.resendVerification({ email: user.email });
                    if (res.devVerifyUrl) {
                      navigate(res.devVerifyUrl);
                    }
                  } finally {
                    setResendingVerification(false);
                  }
                }}
              >
                {resendingVerification ? 'Sending...' : 'Verify Email Now'}
              </button>
            </div>
          )}
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <ClientFormModal
        open={quickClientModal}
        onClose={() => setQuickClientModal(false)}
        onSaved={(res) => {
          if (res?.project?.id) {
            navigate(`/projects/${res.project.id}`);
          }
        }}
      />
    </div>
  );
}
