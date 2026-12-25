import { useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  History,
  Pencil,
  Star,
  Trash2
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDate, formatFileSize, getFileContentUrl } from '../../utils/format.js';
import { AuthImage } from '../common/AuthImage.jsx';

export function FileCard({
  file,
  showProjectMeta = false,
  onPreview,
  onDelete,
  onToggleFavorite,
  onRevisions
}) {
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const isImage = file.file_kind === 'image';
  const isPdf = file.file_kind === 'pdf';
  const isVideo = file.file_kind === 'video';
  const tags = Array.isArray(file.tags) ? file.tags : [];
  const versionNum = Number(file.current_version || 1);
  const revCount = Number(file.revision_count || 1);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await api.files.downloadContent(getFileContentUrl(file.id, true), file.original_name);
    } catch (err) {
      toast.error(err.message || 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="lux-card lux-card-interactive h-100 d-flex flex-column overflow-hidden">
      {/* Thumbnail / Preview Area */}
      <div
        className="position-relative gold-frame-thumb rounded-0 border-0 border-bottom"
        style={{
          cursor: 'pointer',
          borderColor: 'rgba(140, 107, 61, 0.35)'
        }}
        onClick={() => onPreview?.(file)}
      >
        {isImage ? (
          <AuthImage
            src={getFileContentUrl(file)}
            version={file.active_revision_id || file.current_version || ''}
            alt={file.original_name}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-2 p-3">
            {isPdf && <FileText size={34} className="text-gold" strokeWidth={1.6} />}
            {isVideo && <Film size={34} className="text-gold" strokeWidth={1.6} />}
            {!isPdf && !isVideo && <FileSpreadsheet size={34} className="text-beige" strokeWidth={1.6} />}
            <span
              className="badge rounded-pill text-uppercase"
              style={{
                background: 'rgba(201,169,110,0.14)',
                color: '#c9a96e',
                border: '1px solid rgba(201,169,110,0.28)',
                fontSize: 10
              }}
            >
              {file.file_ext?.replace('.', '') || file.file_kind}
            </span>
          </div>
        )}

        {file.drawing_type && (
          <span
            className="position-absolute top-0 start-0 m-2 px-2 py-1 rounded-2 fw-medium"
            style={{
              background: 'rgba(9,10,13,0.82)',
              border: '1px solid rgba(201,169,110,0.35)',
              color: '#dfc48c',
              fontSize: 10.5
            }}
          >
            {file.drawing_type}
          </span>
        )}

        <div className="position-absolute top-0 end-0 m-2 d-flex align-items-center gap-1">
          {(revCount > 1 || versionNum > 1) && (
            <span
              className="px-2 py-1 rounded-2 fw-semibold tabular-nums"
              style={{
                background: 'rgba(9,10,13,0.85)',
                border: '1px solid rgba(216,184,117,0.45)',
                color: '#d8b875',
                fontSize: 10.5
              }}
              title={`${revCount} versions saved`}
            >
              v{versionNum}
            </span>
          )}
          {isImage && onToggleFavorite && (
            <button
              type="button"
              className="btn btn-sm p-1 rounded-circle border-0 d-inline-flex"
              style={{
                background: 'rgba(9,10,13,0.82)',
                color: file.is_favorite ? '#D8B875' : '#A8A29A'
              }}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(file);
              }}
              title={file.is_favorite ? 'Remove from Favorites' : 'Mark Favorite'}
            >
              <Star size={13} fill={file.is_favorite ? '#D8B875' : 'none'} />
            </button>
          )}
        </div>
      </div>

      {/* Details */}
      <div className="p-3 d-flex flex-column flex-grow-1 justify-content-between gap-2">
        <div>
          <div
            className="fw-semibold text-white text-truncate"
            style={{ cursor: 'pointer', fontSize: 13.5 }}
            title={file.original_name}
            onClick={() => onPreview?.(file)}
          >
            {file.original_name}
          </div>

          {showProjectMeta && (
            <div className="small text-gold text-truncate mt-1">
              {file.client_name} · {file.project_name}
            </div>
          )}

          {file.folder_name && (
            <div className="text-muted-custom text-truncate" style={{ fontSize: 11.5 }}>
              {file.folder_name}
            </div>
          )}

          {file.description && (
            <div
              className="text-soft mt-1"
              style={{
                fontSize: 12,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden'
              }}
            >
              {file.description}
            </div>
          )}

          {tags.length > 0 && (
            <div className="d-flex flex-wrap gap-1 mt-2">
              {tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0 rounded-2"
                  style={{
                    background: 'rgba(201,164,92,0.16)',
                    border: '1px solid rgba(166,124,61,0.35)',
                    color: '#6b6257',
                    fontSize: 10.5
                  }}
                >
                  {tag}
                </span>
              ))}
              {tags.length > 3 && (
                <span className="text-muted-custom" style={{ fontSize: 10.5 }}>
                  +{tags.length - 3}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="d-flex align-items-center justify-content-between pt-2 border-top" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
          <span className="text-muted-custom tabular-nums" style={{ fontSize: 11.5 }}>
            {formatDate(file.created_at)} · {formatFileSize(file.file_size)}
          </span>

          <div className="d-flex align-items-center gap-1">
            {onRevisions && (
              <button
                type="button"
                className="btn btn-sm p-1 text-gold border-0"
                onClick={() => onRevisions(file)}
                title="Design Version History"
              >
                <History size={14} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm p-1 text-soft border-0"
              onClick={() => onPreview?.(file)}
              title="Preview & Edit"
            >
              <Eye size={15} />
            </button>
            <button
              type="button"
              className="btn btn-sm p-1 text-soft border-0"
              onClick={handleDownload}
              disabled={downloading}
              title="Download"
            >
              <Download size={15} />
            </button>
            <button
              type="button"
              className="btn btn-sm p-1 text-soft border-0"
              onClick={() => onPreview?.(file)}
              title="Rename / Tags"
            >
              <Pencil size={14} />
            </button>
            {onDelete && (
              <button
                type="button"
                className="btn btn-sm p-1 border-0"
                style={{ color: '#d15b5b' }}
                onClick={() => onDelete(file)}
                title="Move to Recycle Bin"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
