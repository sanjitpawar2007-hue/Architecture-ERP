import { Component } from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.'
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-vh-100 d-flex align-items-center justify-content-center p-4 marble-login-bg">
          <div className="lux-card p-4 p-md-5 text-center" style={{ maxWidth: 460 }}>
            <ShieldAlert size={40} className="text-gold mb-3" />
            <h5 className="fw-semibold text-white mb-2">Workspace Recovery Required</h5>
            <p className="small text-soft mb-4">{this.state.message}</p>
            <button
              type="button"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              onClick={() => window.location.reload()}
            >
              <RotateCcw size={15} />
              <span>Reload ArchitectERP</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
