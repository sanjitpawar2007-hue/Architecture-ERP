import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Plus,
  Trash2
} from 'lucide-react';
import { api } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { calculateProjectDuration, daysUntil, formatDate } from '../utils/format.js';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { MilestoneModal } from '../components/projects/MilestoneModal.jsx';
import { ReminderModal } from '../components/projects/ReminderModal.jsx';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CalendarPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [projects, setProjects] = useState(() => api.peek.calendar()?.projects || []);
  const [milestones, setMilestones] = useState(() => api.peek.calendar()?.milestones || []);
  const [reminders, setReminders] = useState(() => api.peek.reminders()?.reminders || []);
  const [loading, setLoading] = useState(
    () => api.peek.calendar() === undefined || api.peek.reminders() === undefined
  );

  const [cursorDate, setCursorDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);

  const loadCalendar = useCallback(async () => {
    try {
      const [calRes, remRes] = await Promise.all([
        api.milestones.calendar(),
        api.reminders.list()
      ]);
      setProjects(calRes.projects || []);
      setMilestones(calRes.milestones || []);
      setReminders(remRes.reminders || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const calendarCells = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday start
    const gridStart = new Date(year, month, 1 - startOffset);

    const cells = [];
    const todayIso = new Date().toISOString().slice(0, 10);

    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        date: d,
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === month,
        isToday: iso === todayIso
      });
    }
    return cells;
  }, [cursorDate]);

  const eventsByDate = useMemo(() => {
    const map = new Map();
    const push = (dateVal, evt) => {
      if (!dateVal) return;
      const key = String(dateVal).slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(evt);
    };

    for (const m of milestones) {
      push(m.due_date, {
        id: `ms-${m.id}`,
        title: m.title,
        subtitle: m.project_name,
        projectId: m.project_id,
        kind: m.status === 'Completed' ? 'completed' : 'milestone'
      });
    }

    for (const r of reminders) {
      push(r.due_date, {
        id: `rem-${r.id}`,
        title: `Reminder: ${r.title}`,
        subtitle: r.project_name || 'Studio Reminder',
        projectId: r.project_id,
        kind: r.status === 'Completed' ? 'completed' : r.priority === 'Urgent' ? 'deadline' : 'milestone'
      });
    }

    for (const p of projects) {
      push(p.expected_completion_date, {
        id: `end-${p.id}`,
        title: `Due: ${p.name}`,
        subtitle: p.client_name,
        projectId: p.id,
        kind: p.status === 'Completed' ? 'completed' : 'deadline'
      });
      push(p.start_date, {
        id: `start-${p.id}`,
        title: `Start: ${p.name}`,
        subtitle: p.client_name,
        projectId: p.id,
        kind: 'start'
      });
    }

    return map;
  }, [projects, milestones]);

  const upcomingMilestones = useMemo(
    () => milestones.filter((m) => m.status !== 'Completed').slice(0, 10),
    [milestones]
  );

  const toggleMilestoneStatus = async (ms) => {
    const next = ms.status === 'Completed' ? 'In Progress' : 'Completed';
    try {
      await api.milestones.update(ms.id, { status: next });
      toast.success(`Milestone updated to ${next}.`);
      loadCalendar();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const toggleReminderStatus = async (rem) => {
    const next = rem.status === 'Completed' ? 'Pending' : 'Completed';
    try {
      await api.reminders.update(rem.id, { status: next });
      toast.success(`Reminder marked ${next}.`);
      loadCalendar();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteReminder = async (remId) => {
    try {
      await api.reminders.remove(remId);
      toast.success('Reminder deleted.');
      loadCalendar();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const monthLabel = cursorDate.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric'
  });

  if (loading) {
    return <div className="py-5 text-center text-soft">Loading studio calendar & project schedules...</div>;
  }

  return (
    <div className="d-flex flex-column gap-4">
      <div className="row g-4">
        {/* Calendar Grid */}
        <div className="col-12 col-xl-8">
          <div className="lux-card overflow-hidden">
            <div className="p-3 p-md-4 d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
              <div className="d-flex align-items-center gap-2">
                <CalendarDays size={18} className="text-gold" />
                <h5 className="fw-semibold mb-0">{monthLabel}</h5>
              </div>

              <div className="d-flex align-items-center gap-2">
                <button
                  type="button"
                  className="btn btn-graphite btn-sm p-2"
                  onClick={() =>
                    setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                  }
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-graphite btn-sm"
                  onClick={() => {
                    const now = new Date();
                    setCursorDate(new Date(now.getFullYear(), now.getMonth(), 1));
                  }}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="btn btn-graphite btn-sm p-2"
                  onClick={() =>
                    setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                  }
                >
                  <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1 ms-1"
                  onClick={() => setMilestoneModalOpen(true)}
                  disabled={projects.length === 0}
                >
                  <Plus size={14} /> Milestone
                </button>
                <button
                  type="button"
                  className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                  onClick={() => {
                    setEditingReminder(null);
                    setReminderModalOpen(true);
                  }}
                >
                  <BellRing size={14} /> Reminder
                </button>
              </div>
            </div>

            <div className="calendar-grid">
              {WEEKDAYS.map((day) => (
                <div key={day} className="calendar-cell-head">
                  {day}
                </div>
              ))}
              {calendarCells.map((cell) => {
                const dayEvents = eventsByDate.get(cell.iso) || [];
                return (
                  <div
                    key={cell.iso}
                    className={`calendar-cell ${cell.inMonth ? '' : 'outside'} ${
                      cell.isToday ? 'today' : ''
                    }`}
                  >
                    <div
                      className={`small fw-semibold tabular-nums ${
                        cell.isToday ? 'text-gold' : cell.inMonth ? 'text-white' : 'text-muted-custom'
                      }`}
                    >
                      {cell.dayNum}
                    </div>
                    {dayEvents.slice(0, 3).map((evt) => {
                      const styleMap = {
                        deadline: {
                          bg: 'rgba(209,91,91,0.18)',
                          color: '#f2a1a1',
                          border: '1px solid rgba(209,91,91,0.3)'
                        },
                        milestone: {
                          bg: 'rgba(201,169,110,0.16)',
                          color: '#dfc48c',
                          border: '1px solid rgba(201,169,110,0.3)'
                        },
                        start: {
                          bg: 'rgba(110,168,220,0.15)',
                          color: '#9cc8f0',
                          border: '1px solid rgba(110,168,220,0.28)'
                        },
                        completed: {
                          bg: 'rgba(48,184,121,0.15)',
                          color: '#6ce0a9',
                          border: '1px solid rgba(48,184,121,0.28)'
                        }
                      };
                      const st = styleMap[evt.kind] || styleMap.milestone;
                      return (
                        <div
                          key={evt.id}
                          className="calendar-event-chip"
                          style={{ background: st.bg, color: st.color, border: st.border }}
                          title={`${evt.title} (${evt.subtitle})`}
                          onClick={() => navigate(`/projects/${evt.projectId}`)}
                        >
                          {evt.title}
                        </div>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <div className="text-muted-custom" style={{ fontSize: 10.5 }}>
                        +{dayEvents.length - 3} more
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Upcoming Milestones Panel */}
        <div className="col-12 col-xl-4">
          <div className="lux-card p-3 p-md-4 h-100">
            <h6 className="fw-semibold mb-1">Upcoming Milestones & Deadlines</h6>
            <div className="text-muted-custom small mb-3">
              Click circle to toggle completion status
            </div>
            <div className="d-flex flex-column gap-2">
              {upcomingMilestones.length === 0 ? (
                <div className="text-soft small py-4 text-center">
                  All scheduled milestones are completed.
                </div>
              ) : (
                upcomingMilestones.map((ms) => {
                  const diff = daysUntil(ms.due_date);
                  const overdue = diff !== null && diff < 0;
                  return (
                    <div
                      key={ms.id}
                      className="lux-surface p-3 d-flex align-items-start justify-content-between gap-2"
                    >
                      <div className="d-flex align-items-start gap-2 min-w-0">
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 mt-1"
                          onClick={() => toggleMilestoneStatus(ms)}
                        >
                          {ms.status === 'Completed' ? (
                            <CheckCircle2 size={17} style={{ color: '#30b879' }} />
                          ) : (
                            <Circle size={17} className="text-muted-custom" />
                          )}
                        </button>
                        <div
                          className="min-w-0"
                          style={{ cursor: 'pointer' }}
                          onClick={() => navigate(`/projects/${ms.project_id}`)}
                        >
                          <div className="small fw-semibold text-white text-truncate">{ms.title}</div>
                          <div className="text-muted-custom text-truncate" style={{ fontSize: 11.5 }}>
                            {ms.project_name} · {ms.client_name}
                          </div>
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <div className="small tabular-nums">{formatDate(ms.due_date)}</div>
                        <div
                          style={{
                            fontSize: 11,
                            color: overdue ? '#d15b5b' : diff <= 7 ? '#e09f3e' : '#9ea4b0'
                          }}
                        >
                          {overdue
                            ? `${Math.abs(diff)}d late`
                            : diff === 0
                              ? 'Today'
                              : `${diff}d left`}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Project Timelines Summary Table */}
      <div className="lux-card overflow-hidden">
        <div className="p-4 border-bottom" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
          <h6 className="fw-semibold mb-0">Master Project Timeline Schedule</h6>
        </div>
        <div className="table-responsive">
          <table className="lux-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Client</th>
                <th>Start Date</th>
                <th>Expected Completion</th>
                <th>Actual Completion</th>
                <th>Planned Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr
                  key={p.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/projects/${p.id}`)}
                >
                  <td>
                    <div className="fw-semibold text-white">{p.name}</div>
                    <div className="text-gold small">{p.project_code}</div>
                  </td>
                  <td>{p.client_name}</td>
                  <td className="tabular-nums">{formatDate(p.start_date)}</td>
                  <td className="tabular-nums">{formatDate(p.expected_completion_date)}</td>
                  <td className="tabular-nums">{formatDate(p.actual_completion_date)}</td>
                  <td className="text-soft">
                    {calculateProjectDuration(p.start_date, p.expected_completion_date)}
                  </td>
                  <td>
                    <StatusBadge status={p.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Project Reminders Panel */}
      <div className="lux-card p-3 p-md-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h6 className="fw-semibold mb-0 d-flex align-items-center gap-2">
              <BellRing size={17} className="text-gold" /> Studio &amp; Project Reminders ({reminders.length})
            </h6>
            <div className="text-muted-custom small">
              Priority-tracked reminders synced with architect notifications
            </div>
          </div>
          <button
            type="button"
            className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => {
              setEditingReminder(null);
              setReminderModalOpen(true);
            }}
          >
            <Plus size={14} /> Schedule Reminder
          </button>
        </div>

        {reminders.length === 0 ? (
          <div className="text-soft small py-3 text-center">No reminders scheduled yet.</div>
        ) : (
          <div className="row g-2">
            {reminders.map((rem) => {
              const diff = daysUntil(rem.due_date);
              const overdue = rem.status === 'Pending' && diff !== null && diff < 0;
              return (
                <div key={rem.id} className="col-md-6 col-xl-4">
                  <div
                    className="lux-surface p-3 h-100 d-flex flex-column gap-2"
                    style={{
                      borderColor: overdue ? 'rgba(212,98,98,0.45)' : undefined
                    }}
                  >
                    <div className="d-flex align-items-start justify-content-between gap-2">
                      <div className="d-flex align-items-start gap-2 min-w-0">
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 mt-1"
                          onClick={() => toggleReminderStatus(rem)}
                        >
                          {rem.status === 'Completed' ? (
                            <CheckCircle2 size={17} style={{ color: '#34c27f' }} />
                          ) : (
                            <Circle size={17} className="text-gold" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div
                            className={`small fw-semibold ${
                              rem.status === 'Completed' ? 'text-decoration-line-through text-soft' : 'text-white'
                            }`}
                          >
                            {rem.title}
                          </div>
                          <div className="text-muted-custom" style={{ fontSize: 11 }}>
                            {rem.project_name || 'General Reminder'} · {formatDate(rem.due_date)} {rem.due_time}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={rem.priority} />
                    </div>
                    {rem.description && <div className="small text-soft">{rem.description}</div>}
                    <div className="d-flex justify-content-between align-items-center mt-auto pt-2 border-top" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
                      <StatusBadge status={rem.status} />
                      <div className="d-flex gap-1">
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm py-0 px-2"
                          onClick={() => {
                            setEditingReminder(rem);
                            setReminderModalOpen(true);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost-danger btn-sm p-1"
                          onClick={() => handleDeleteReminder(rem.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <MilestoneModal
        open={milestoneModalOpen}
        projects={projects}
        onClose={() => setMilestoneModalOpen(false)}
        onSaved={loadCalendar}
      />

      <ReminderModal
        open={reminderModalOpen}
        projects={projects}
        reminder={editingReminder}
        onClose={() => setReminderModalOpen(false)}
        onSaved={loadCalendar}
      />
    </div>
  );
}
