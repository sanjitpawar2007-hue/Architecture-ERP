import { useEffect, useState } from 'react';
import { CheckSquare, FileDown, FileText, Square, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { getFileContentUrl } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { AuthImage } from '../common/AuthImage.jsx';

export function ProjectReportModal({ open, project, folders = [], onClose }) {
  const toast = useToast();
  const [includeOverview, setIncludeOverview] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeMilestones, setIncludeMilestones] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [includeSuggestions, setIncludeSuggestions] = useState(true);
  const [includeRevisions, setIncludeRevisions] = useState(true);
  const [includeFinancials, setIncludeFinancials] = useState(false);

  const [projectPhotos, setProjectPhotos] = useState([]);
  const [selectedFileIds, setSelectedFileIds] = useState(new Set());
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!open || !project?.id) return;
    setLoadingPhotos(true);
    api.projects
      .listFiles(project.id, { file_kind: 'image' })
      .then((res) => {
        const list = res.files || [];
        setProjectPhotos(list);
        setSelectedFileIds(new Set(list.slice(0, 12).map((f) => f.id)));
      })
      .catch(() => {})
      .finally(() => setLoadingPhotos(false));
  }, [open, project?.id]);

  if (!open || !project) return null;

  const togglePhoto = (id) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const blob = await api.projects.generateReportPdf(project.id, {
        includeOverview,
        includeNotes,
        includeMilestones,
        includePhotos,
        selectedFileIds: includePhotos ? Array.from(selectedFileIds) : [],
        includeSuggestions,
        includeRevisions,
        includeFinancials
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = `${project.project_code}-${project.name}`.replace(/[^a-zA-Z0-9._-]+/g, '-');
      a.href = url;
      a.download = `${safeName}-Report.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Generated PDF dossier for "${project.name}".`);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={() => !generating && onClose()}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <FileText size={18} className="text-gold" />
            <div>
              <h6 className="mb-0 fw-semibold">Generate Project Report (PDF)</h6>
              <div className="text-muted-custom" style={{ fontSize: 11 }}>
                {project.client_name} · {project.name} ({project.project_code})
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={() => !generating && onClose()}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleGenerate}>
          <div className="lux-modal-body d-flex flex-column gap-3" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
            <div className="lux-surface p-3">
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                Select Report Sections
              </div>
              <div className="row g-2 small">
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeOverview}
                      onChange={(e) => setIncludeOverview(e.target.checked)}
                    />
                    <span>Cover &amp; Project Overview</span>
                  </label>
                </div>
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => setIncludeNotes(e.target.checked)}
                    />
                    <span>Architect Brief &amp; Project Notes</span>
                  </label>
                </div>
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeMilestones}
                      onChange={(e) => setIncludeMilestones(e.target.checked)}
                    />
                    <span>Timeline &amp; Important Milestones</span>
                  </label>
                </div>
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includePhotos}
                      onChange={(e) => setIncludePhotos(e.target.checked)}
                    />
                    <span>Selected Project Photographs (Interior, Exterior, Furniture...)</span>
                  </label>
                </div>
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeSuggestions}
                      onChange={(e) => setIncludeSuggestions(e.target.checked)}
                    />
                    <span>Design Suggestions &amp; Approved References</span>
                  </label>
                </div>
                <div className="col-md-6">
                  <label className="d-flex align-items-center gap-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeRevisions}
                      onChange={(e) => setIncludeRevisions(e.target.checked)}
                    />
                    <span>Design Version History</span>
                  </label>
                </div>
                <div className="col-12 pt-2 border-top" style={{ borderColor: 'rgba(140,107,61,0.25)' }}>
                  <label className="d-flex align-items-center gap-2 fw-semibold text-gold" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeFinancials}
                      onChange={(e) => setIncludeFinancials(e.target.checked)}
                    />
                    <span>Include Confidential Financial Summary &amp; Payment Records (Page 5)</span>
                  </label>
                  <div className="text-muted-custom mt-1" style={{ fontSize: 11, paddingLeft: 20 }}>
                    Unchecked by default for client-facing presentations; enable for accounting/billing dossiers.
                  </div>
                </div>
              </div>
            </div>

            {includePhotos && (
              <div className="lux-surface p-3">
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                  <span className="small text-gold fw-semibold text-uppercase">
                    Choose Photographs ({selectedFileIds.size} selected · max 12 embedded)
                  </span>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-graphite btn-sm py-0 px-2"
                      onClick={() => setSelectedFileIds(new Set(projectPhotos.slice(0, 12).map((p) => p.id)))}
                    >
                      Top 12
                    </button>
                    <button
                      type="button"
                      className="btn btn-graphite btn-sm py-0 px-2"
                      onClick={() => setSelectedFileIds(new Set())}
                    >
                      None
                    </button>
                  </div>
                </div>

                {loadingPhotos ? (
                  <div className="text-soft small py-3">Loading project images...</div>
                ) : projectPhotos.length === 0 ? (
                  <div className="text-muted-custom small py-2">
                    No project images uploaded across {folders.length} folders yet.
                  </div>
                ) : (
                  <div className="row g-2" style={{ maxHeight: 230, overflowY: 'auto' }}>
                    {projectPhotos.map((img) => {
                      const active = selectedFileIds.has(img.id);
                      return (
                        <div key={img.id} className="col-6 col-sm-4 col-md-3">
                          <div
                            className="lux-card p-1 h-100"
                            style={{
                              cursor: 'pointer',
                              borderColor: active ? '#D8B875' : undefined
                            }}
                            onClick={() => togglePhoto(img.id)}
                          >
                            <div className="gold-frame-thumb position-relative" style={{ height: 76 }}>
                              <AuthImage
                                src={getFileContentUrl(img)}
                                version={img.active_revision_id || img.current_version || ''}
                                alt={img.original_name}
                                loading="lazy"
                              />
                              <span
                                className="position-absolute top-0 end-0 m-1 p-1 rounded-1 d-inline-flex"
                                style={{ background: 'rgba(9,9,9,0.85)', color: '#D8B875' }}
                              >
                                {active ? <CheckSquare size={12} /> : <Square size={12} />}
                              </span>
                            </div>
                            <div className="small text-white text-truncate mt-1 px-1" style={{ fontSize: 11 }}>
                              {img.original_name}
                            </div>
                            <div className="text-gold text-truncate px-1" style={{ fontSize: 10 }}>
                              {img.folder_name}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lux-modal-footer">
            <button
              type="button"
              className="btn btn-graphite"
              onClick={onClose}
              disabled={generating}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              disabled={generating}
            >
              {generating ? <ButtonSpinner size={14} /> : <FileDown size={15} />}
              <span>{generating ? 'Rendering Executive PDF...' : 'Download PDF Report'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
