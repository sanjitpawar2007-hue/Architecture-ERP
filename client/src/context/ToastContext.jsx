import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message, type = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => removeToast(id), 4200);
    },
    [removeToast]
  );

  const toast = useMemo(
    () => ({
      success: (msg) => pushToast(msg, 'success'),
      error: (msg) => pushToast(msg, 'error'),
      info: (msg) => pushToast(msg, 'info')
    }),
    [pushToast]
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toast-stack no-print" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className="toast-item">
            {item.type === 'success' && <CheckCircle2 size={18} style={{ color: '#30b879', flexShrink: 0, marginTop: 2 }} />}
            {item.type === 'error' && <AlertCircle size={18} style={{ color: '#d15b5b', flexShrink: 0, marginTop: 2 }} />}
            {item.type === 'info' && <Info size={18} style={{ color: '#c9a96e', flexShrink: 0, marginTop: 2 }} />}
            <div className="flex-grow-1 small">{item.message}</div>
            <button
              type="button"
              className="btn btn-sm p-0 text-soft border-0"
              onClick={() => removeToast(item.id)}
              aria-label="Dismiss notification"
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
