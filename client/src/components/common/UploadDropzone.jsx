import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  Loader2,
  RefreshCw,
  Trash2,
  UploadCloud
} from 'lucide-react';
import { formatFileSize } from '../../utils/format.js';
import {
  getAcceptForProfile,
  getProfileFormatSummary,
  MAX_BATCH_FILES
} from '../../services/uploadService.js';

function renderFileKindFallback(ext = '') {
  const lower = ext.toLowerCase();
  if (lower === '.pdf') return <FileText size={22} className="text-gold" />;
  if (['.mp4', '.webm', '.mov'].includes(lower)) return <Film size={22} className="text-gold" />;
  return <FileSpreadsheet size={22} className="text-beige" />;
}

export function UploadDropzone({
  items = [],
  profile = 'project_file',
  maxMb = 100,
  maxFiles = MAX_BATCH_FILES,
  disabled = false,
  compact = false,
  onFilesSelected,
  onRemoveItem,
  onRetryItem,
  onPreviewSaved
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const acceptAttr = getAcceptForProfile(profile);
  const formatsText = getProfileFormatSummary(profile);
  const multiple = maxFiles > 1;

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled && e.dataTransfer?.files?.length) {
      onFilesSelected?.(e.dataTransfer.files);
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        className={`upload-dropzone ${dragging ? 'dragging' : ''} ${compact ? 'py-3 px-3' : ''}`}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <UploadCloud size={compact ? 24 : 30} className="text-gold mb-2" />
        <div className="fw-semibold text-white">
          {multiple
            ? items.length > 0
              ? 'Click or drop more files to add to upload queue'
              : `Drop ${formatsText} here`
            : items.length > 0
              ? 'Click or drop a file to replace attachment'
              : `Drop ${formatsText} here`}
        </div>
        <div className="text-soft small mt-1">
          Or click to browse · Supported: {formatsText}
          {multiple ? ` · Max ${maxFiles} files per batch` : ''} · Up to {maxMb} MB each
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple={multiple}
          accept={acceptAttr}
          className="d-none"
          disabled={disabled}
          onChange={(e) => {
            if (e.target.files?.length) {
              onFilesSelected?.(e.target.files);
            }
            e.target.value = '';
          }}
        />
      </div>

      {items.length > 0 && (
        <div className="row g-2" style={{ maxHeight: compact ? 180 : 250, overflowY: 'auto' }}>
          {items.map((item, idx) => {
            const isUploading = item.status === 'uploading';
            const isUploaded = item.status === 'uploaded';
            const isError = item.status === 'error';

            return (
              <div
                key={item.id || item.dedupeKey || idx}
                className={maxFiles === 1 ? 'col-12' : 'col-6 col-sm-4 col-md-3'}
              >
                <div
                  className="lux-surface p-2 h-100 d-flex flex-column gap-1 position-relative"
                  style={{
                    borderColor: isError
                      ? 'rgba(212, 98, 98, 0.55)'
                      : isUploaded
                        ? 'rgba(52, 194, 127, 0.45)'
                        : undefined
                  }}
                >
                  <div className="gold-frame-thumb position-relative">
                    {item.isImage && item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.name} />
                    ) : (
                      <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-1">
                        {renderFileKindFallback(item.ext)}
                        <span className="small text-uppercase text-muted-custom" style={{ fontSize: 10 }}>
                          {item.ext?.replace('.', '') || 'FILE'}
                        </span>
                      </div>
                    )}

                    {/* Status Badge Overlay */}
                    {isUploading && (
                      <span
                        className="position-absolute top-0 end-0 m-1 px-2 py-0 rounded-pill small d-inline-flex align-items-center gap-1"
                        style={{ background: 'rgba(11,11,11,0.88)', color: '#d8b875', fontSize: 10.5 }}
                      >
                        <Loader2 size={10} className="archi-spin" /> {item.progress}%
                      </span>
                    )}
                    {isUploaded && (
                      <span
                        className="position-absolute top-0 end-0 m-1 p-1 rounded-circle d-inline-flex"
                        style={{ background: 'rgba(11,11,11,0.88)', color: '#34c27f' }}
                        title="Saved permanently"
                      >
                        <CheckCircle2 size={12} />
                      </span>
                    )}
                    {isError && (
                      <span
                        className="position-absolute top-0 end-0 m-1 p-1 rounded-circle d-inline-flex"
                        style={{ background: 'rgba(11,11,11,0.88)', color: '#f49595' }}
                        title={item.error}
                      >
                        <AlertCircle size={12} />
                      </span>
                    )}
                  </div>

                  <div className="small fw-medium text-white text-truncate" title={item.name}>
                    {item.name}
                  </div>

                  {isError && (
                    <div
                      className="text-truncate"
                      style={{ color: '#f49595', fontSize: 10.5 }}
                      title={item.error}
                    >
                      {item.error}
                    </div>
                  )}

                  {isUploading && (
                    <div
                      className="w-100 rounded-pill overflow-hidden my-1"
                      style={{ height: 4, background: 'rgba(216,184,117,0.18)' }}
                    >
                      <div
                        style={{
                          width: `${item.progress}%`,
                          height: '100%',
                          background: '#d8b875',
                          transition: 'width 120ms ease'
                        }}
                      />
                    </div>
                  )}

                  <div className="d-flex justify-content-between align-items-center mt-auto">
                    <span className="text-muted-custom" style={{ fontSize: 10.5 }}>
                      {formatFileSize(item.size)}
                    </span>

                    <div className="d-flex align-items-center gap-1">
                      {isUploaded && item.savedFile && onPreviewSaved && (
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-gold"
                          onClick={() => onPreviewSaved(item.savedFile)}
                          title="Preview saved file"
                        >
                          <Eye size={13} />
                        </button>
                      )}
                      {isError && onRetryItem && !disabled && (
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-gold"
                          onClick={() => onRetryItem(item)}
                          title="Retry this file"
                        >
                          <RefreshCw size={12} />
                        </button>
                      )}
                      {!isUploading && onRemoveItem && !disabled && (
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0"
                          style={{ color: '#d46262' }}
                          onClick={() => onRemoveItem(idx)}
                          title="Remove from queue"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
