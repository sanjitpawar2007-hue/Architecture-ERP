import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  Lightbulb,
  Tag,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDate, formatFileSize, getSuggestionImageUrl } from '../../utils/format.js';
import { StatusBadge } from '../common/StatusBadge.jsx';
import { AuthImage } from '../common/AuthImage.jsx';

export function SuggestionLightboxModal({ suggestion, onClose, onAssign }) {
  const toast = useToast();
  const [activeIndex, setActiveIndex] = useState(0);

  const images = suggestion?.images || [];

  useEffect(() => {
    setActiveIndex(0);
  }, [suggestion]);

  useEffect(() => {
    if (!suggestion) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && activeIndex > 0) setActiveIndex((i) => i - 1);
      if (e.key === 'ArrowRight' && activeIndex < images.length - 1) setActiveIndex((i) => i + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [suggestion, activeIndex, images.length, onClose]);

  if (!suggestion) return null;

  const activeImg = images[activeIndex] || null;

  return (
    <div className="lightbox-backdrop no-print" onClick={onClose}>
      {/* Top Bar */}
      <div
        className="d-flex align-items-center justify-content-between px-4 py-3 border-bottom"
        style={{ borderColor: 'rgba(166, 124, 61, 0.3)', background: 'rgba(250, 247, 241, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="d-flex align-items-center gap-2">
            <Lightbulb size={16} className="text-gold flex-shrink-0" />
            <span className="fw-semibold text-white text-truncate">{suggestion.title}</span>
            <span className="status-pill status-progress">{suggestion.category_name}</span>
          </div>
          <div className="text-soft small">
            {images.length} reference image(s)
            {activeImg ? ` · ${activeImg.original_name} (${formatFileSize(activeImg.file_size)})` : ''}
          </div>
        </div>

        <div className="d-flex align-items-center gap-2">
          {onAssign && (
            <button
              type="button"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
              onClick={() => onAssign(suggestion)}
            >
              <FolderPlus size={14} /> Link to Project
            </button>
          )}
          {activeImg && (
            <button
              type="button"
              onClick={() =>
                api.files
                  .downloadContent(getSuggestionImageUrl(activeImg.id, true), activeImg.original_name)
                  .catch((err) => toast.error(err.message || 'Download failed.'))
              }
              className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
            >
              <Download size={14} /> Download
            </button>
          )}
          <button type="button" className="btn btn-graphite btn-sm p-2" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Viewer + Spec Drawer */}
      <div
        className="flex-grow-1 d-flex flex-column flex-lg-row overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-grow-1 d-flex flex-column overflow-hidden">
          <div className="flex-grow-1 position-relative d-flex align-items-center justify-content-center p-3 p-md-4 overflow-hidden">
            {activeIndex > 0 && (
              <button
                type="button"
                className="btn btn-graphite position-absolute start-0 ms-3 top-50 translate-middle-y rounded-circle p-2"
                style={{ zIndex: 5 }}
                onClick={() => setActiveIndex((i) => i - 1)}
              >
                <ChevronLeft size={20} />
              </button>
            )}

            {activeImg ? (
              <AuthImage
                src={getSuggestionImageUrl(activeImg.id)}
                alt={activeImg.original_name}
                style={{
                  maxWidth: '100%',
                  maxHeight: '68vh',
                  objectFit: 'contain',
                  borderRadius: 12,
                  border: '1px solid rgba(140, 107, 61, 0.55)',
                  boxShadow: '0 22px 60px rgba(0,0,0,0.72)'
                }}
              />
            ) : (
              <div className="text-soft">No reference images uploaded for this suggestion yet.</div>
            )}

            {activeIndex < images.length - 1 && (
              <button
                type="button"
                className="btn btn-graphite position-absolute end-0 me-3 top-50 translate-middle-y rounded-circle p-2"
                style={{ zIndex: 5 }}
                onClick={() => setActiveIndex((i) => i + 1)}
              >
                <ChevronRight size={20} />
              </button>
            )}
          </div>

          {/* Thumbnail Strip */}
          {images.length > 1 && (
            <div
              className="px-4 py-2 border-top d-flex align-items-center justify-content-center gap-2 overflow-auto"
              style={{ borderColor: 'rgba(166, 124, 61, 0.28)', background: '#f3efe7' }}
            >
              {images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  className="p-0 rounded-2 overflow-hidden flex-shrink-0"
                  style={{
                    width: 72,
                    height: 50,
                    border:
                      idx === activeIndex
                        ? '2px solid #d6b477'
                        : '1px solid rgba(140, 107, 61, 0.35)',
                    opacity: idx === activeIndex ? 1 : 0.65,
                    background: '#e8e2d8'
                  }}
                  onClick={() => setActiveIndex(idx)}
                >
                  <AuthImage
                    src={getSuggestionImageUrl(img.id)}
                    alt={img.original_name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details Sidebar */}
        <div
          className="border-start p-4 overflow-auto d-flex flex-column gap-3"
          style={{
            width: '100%',
            maxWidth: 340,
            borderColor: 'rgba(166, 124, 61, 0.32)',
            background: '#fbf9f5'
          }}
        >
          <div>
            <div className="text-muted-custom small">Design Description</div>
            <div className="small text-white mt-1">
              {suggestion.description || 'No description added.'}
            </div>
          </div>

          {suggestion.tags?.length > 0 && (
            <div>
              <div className="text-muted-custom small mb-2 d-flex align-items-center gap-1">
                <Tag size={12} className="text-gold" /> Tags
              </div>
              <div className="d-flex flex-wrap gap-1">
                {suggestion.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2 py-1 rounded-2 small"
                    style={{
                      background: 'rgba(214, 180, 119, 0.1)',
                      border: '1px solid rgba(140, 107, 61, 0.4)',
                      color: '#6b6257',
                      fontSize: 11
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="small text-muted-custom">
            Added {formatDate(suggestion.created_at)}
            {suggestion.created_by_name ? ` by ${suggestion.created_by_name}` : ''}
          </div>

          {suggestion.linked_projects?.length > 0 && (
            <div className="pt-2 border-top" style={{ borderColor: 'rgba(140, 107, 61, 0.25)' }}>
              <div className="text-gold small fw-semibold mb-2">
                Linked Client Projects ({suggestion.linked_projects.length})
              </div>
              <div className="d-flex flex-column gap-2">
                {suggestion.linked_projects.map((lp) => (
                  <div key={lp.link_id} className="lux-surface p-2 px-3">
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <span className="small fw-semibold text-white text-truncate">
                        {lp.project_name}
                      </span>
                      <StatusBadge status={lp.status} />
                    </div>
                    <div className="text-muted-custom" style={{ fontSize: 11 }}>
                      {lp.client_name}
                    </div>
                    {lp.architect_notes && (
                      <div className="small text-soft mt-1">{lp.architect_notes}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
