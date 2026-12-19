const STATUS_CLASS_MAP = {
  Planning: 'status-planning',
  Designing: 'status-designing',
  'In Progress': 'status-progress',
  'On Hold': 'status-hold',
  Completed: 'status-completed',
  Received: 'status-received',
  'Paid in Full': 'status-paid',
  Partial: 'status-progress',
  Unpaid: 'status-hold',
  Pending: 'status-hold',
  Failed: 'status-failed',
  Cancelled: 'status-failed',
  Refunded: 'status-planning',
  Delayed: 'status-delayed',
  Suggested: 'status-planning',
  Shortlisted: 'status-designing',
  Approved: 'status-completed',
  Rejected: 'status-failed',
  Dismissed: 'status-hold',
  Urgent: 'status-failed',
  High: 'status-delayed',
  Medium: 'status-progress',
  Low: 'status-planning'
};

export function StatusBadge({ status }) {
  const cls = STATUS_CLASS_MAP[status] || 'status-planning';
  return (
    <span className={`status-pill ${cls}`}>
      <span className="status-pill-dot" />
      {status}
    </span>
  );
}
