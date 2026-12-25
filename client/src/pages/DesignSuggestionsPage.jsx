import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  FolderPlus,
  Images,
  Lightbulb,
  Pencil,
  Plus,
  Trash2
} from 'lucide-react';
import { api } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { getSuggestionImageUrl } from '../utils/format.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { AuthImage } from '../components/common/AuthImage.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { SuggestionFormModal } from '../components/suggestions/SuggestionFormModal.jsx';
import { SuggestionLightboxModal } from '../components/suggestions/SuggestionLightboxModal.jsx';
import { AssignSuggestionModal } from '../components/suggestions/AssignSuggestionModal.jsx';

export function DesignSuggestionsPage() {
  const toast = useToast();

  const [categories, setCategories] = useState(() => api.peek.suggestionCategories()?.categories || []);
  const [suggestions, setSuggestions] = useState(() => api.peek.suggestions()?.suggestions || []);
  const [projects, setProjects] = useState(() => api.peek.projects()?.projects || []);
  const [loading, setLoading] = useState(() => api.peek.suggestions() === undefined);

  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [search, setSearch] = useState('');
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingSuggestion, setEditingSuggestion] = useState(null);
  const [lightboxSuggestion, setLightboxSuggestion] = useState(null);
  const [assigningSuggestion, setAssigningSuggestion] = useState(null);
  const [deletingSuggestion, setDeletingSuggestion] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadCategoriesAndProjects = useCallback(async () => {
    try {
      const [catRes, projRes] = await Promise.all([
        api.suggestions.categories(),
        api.projects.list()
      ]);
      setCategories(catRes.categories || []);
      setProjects(projRes.projects || []);
    } catch (err) {
      toast.error(err.message);
    }
  }, [toast]);

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadSuggestions = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.suggestions.list({
        category_id: selectedCategoryId,
        search
      });
      if (seq !== requestSeqRef.current) return;
      setSuggestions(res.suggestions || []);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [selectedCategoryId, search, toast]);

  useEffect(() => {
    loadCategoriesAndProjects();
  }, [loadCategoriesAndProjects]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadSuggestions();
      return undefined;
    }
    const t = setTimeout(loadSuggestions, 160);
    return () => clearTimeout(t);
  }, [loadSuggestions]);

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await api.suggestions.createCategory(newCatName.trim());
      toast.success(`Added custom category "${res.category.name}".`);
      setNewCatName('');
      setNewCatOpen(false);
      await loadCategoriesAndProjects();
      setSelectedCategoryId(res.category.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSuggestion) return;
    setDeletingBusy(true);
    try {
      await api.suggestions.remove(deletingSuggestion.id);
      toast.success(`Deleted suggestion "${deletingSuggestion.title}".`);
      setDeletingSuggestion(null);
      loadSuggestions();
      loadCategoriesAndProjects();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingBusy(false);
    }
  };

  const totalCount = categories.reduce((sum, c) => sum + Number(c.suggestion_count || 0), 0);

  return (
    <div className="d-flex flex-column gap-4">
      {/* Header & Search Controls */}
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h5 className="fw-semibold mb-0">Design Suggestions & Inspiration Library</h5>
            <div className="text-muted-custom small">
              Private architect inspiration catalog for client briefings and project shortlisting
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
              onClick={() => setNewCatOpen((v) => !v)}
            >
              <Plus size={14} /> Custom Category
            </button>
            <button
              type="button"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              onClick={() => {
                setEditingSuggestion(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} /> Add Design Suggestion
            </button>
          </div>
        </div>

        {newCatOpen && (
          <form onSubmit={handleAddCategory} className="lux-surface p-2 px-3 d-flex gap-2">
            <input
              type="text"
              className="form-control form-control-sm"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Enter custom category name (e.g., Courtyard Landscapes)"
              required
            />
            <button type="submit" className="btn btn-gold btn-sm flex-shrink-0">
              Create Category
            </button>
          </form>
        )}

        <div className="row g-2 align-items-center">
          <div className="col-md-5">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search suggestion title, description, tags..."
            />
          </div>
          <div className="col-md-7 text-md-end small text-soft">
            Showing <strong className="text-gold">{suggestions.length}</strong> curated design option(s)
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn btn-sm ${!selectedCategoryId ? 'btn-gold' : 'btn-gold-outline'}`}
            onClick={() => setSelectedCategoryId('')}
          >
            All Categories ({totalCount})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`btn btn-sm ${
                selectedCategoryId === cat.id ? 'btn-gold' : 'btn-graphite'
              }`}
              onClick={() => setSelectedCategoryId(cat.id)}
            >
              {cat.name} ({cat.suggestion_count})
            </button>
          ))}
        </div>
      </div>

      {/* Suggestions Gallery Grid */}
      {loading ? (
        <div className="py-5 text-center text-soft">Loading design inspiration library...</div>
      ) : suggestions.length === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="No design suggestions found"
          description="Upload curated interior, exterior, furniture, tile, ceiling, or kitchen reference boards to present during client meetings."
          actionLabel="Add Design Suggestion"
          onAction={() => {
            setEditingSuggestion(null);
            setFormOpen(true);
          }}
        />
      ) : (
        <div className="row g-4">
          {suggestions.map((sug) => {
            const cover = sug.images?.[0] || null;
            const imgCount = sug.images?.length || 0;

            return (
              <div key={sug.id} className="col-12 col-md-6 col-xl-4">
                <div className="lux-card lux-card-interactive h-100 d-flex flex-column overflow-hidden">
                  {/* Gold-Framed Preview Image */}
                  <div
                    className="gold-frame-thumb rounded-0 border-0 border-bottom"
                    style={{ cursor: 'pointer', borderColor: 'rgba(140, 107, 61, 0.35)' }}
                    onClick={() => setLightboxSuggestion(sug)}
                  >
                    {cover ? (
                      <AuthImage src={getSuggestionImageUrl(cover.id)} alt={sug.title} />
                    ) : (
                      <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center text-muted-custom small gap-1">
                        <Images size={24} className="text-gold opacity-75" />
                        <span>No Reference Image</span>
                      </div>
                    )}

                    <div className="position-absolute top-0 start-0 m-3">
                      <span
                        className="px-2 py-1 rounded-2 small fw-semibold"
                        style={{
                          background: 'rgba(11,11,11,0.85)',
                          border: '1px solid #8c6b3d',
                          color: '#d6b477',
                          fontSize: 11
                        }}
                      >
                        {sug.category_name}
                      </span>
                    </div>

                    {imgCount > 0 && (
                      <div className="position-absolute bottom-0 end-0 m-2">
                        <span
                          className="px-2 py-1 rounded-2 small tabular-nums d-inline-flex align-items-center gap-1"
                          style={{
                            background: 'rgba(11,11,11,0.85)',
                            border: '1px solid rgba(140,107,61,0.45)',
                            color: '#f5f1e8',
                            fontSize: 11
                          }}
                        >
                          <Images size={12} className="text-gold" /> {imgCount}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Body */}
                  <div className="p-4 d-flex flex-column flex-grow-1 gap-2">
                    <h6
                      className="fw-semibold text-white mb-0"
                      style={{ cursor: 'pointer' }}
                      onClick={() => setLightboxSuggestion(sug)}
                    >
                      {sug.title}
                    </h6>

                    {sug.description && (
                      <p
                        className="text-soft small mb-1"
                        style={{
                          display: '-webkit-box',
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden'
                        }}
                      >
                        {sug.description}
                      </p>
                    )}

                    {sug.tags?.length > 0 && (
                      <div className="d-flex flex-wrap gap-1 my-1">
                        {sug.tags.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0 rounded-2"
                            style={{
                              background: 'rgba(201, 164, 92, 0.16)',
                              border: '1px solid rgba(166, 124, 61, 0.32)',
                              color: '#6b6257',
                              fontSize: 11
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {sug.linked_projects?.length > 0 && (
                      <div className="mt-1 d-flex flex-wrap gap-1 align-items-center">
                        {sug.linked_projects.slice(0, 2).map((lp) => (
                          <span
                            key={lp.link_id}
                            className="small d-inline-flex align-items-center gap-1"
                            style={{ fontSize: 11 }}
                          >
                            <StatusBadge status={lp.status} />
                            <span className="text-soft text-truncate" style={{ maxWidth: 130 }}>
                              {lp.project_name}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Action Bar */}
                    <div
                      className="d-flex align-items-center justify-content-between gap-2 pt-3 mt-auto border-top"
                      style={{ borderColor: 'rgba(140, 107, 61, 0.25)' }}
                    >
                      <button
                        type="button"
                        className="btn btn-gold-outline btn-sm flex-grow-1 d-inline-flex align-items-center justify-content-center gap-1"
                        onClick={() => setAssigningSuggestion(sug)}
                      >
                        <FolderPlus size={14} /> Link to Project
                      </button>

                      <button
                        type="button"
                        className="btn btn-graphite btn-sm p-2"
                        onClick={() => setLightboxSuggestion(sug)}
                        title="Full-Screen Gallery"
                      >
                        <Eye size={14} className="text-gold" />
                      </button>

                      <button
                        type="button"
                        className="btn btn-graphite btn-sm p-2"
                        onClick={() => {
                          setEditingSuggestion(sug);
                          setFormOpen(true);
                        }}
                        title="Edit Suggestion"
                      >
                        <Pencil size={14} />
                      </button>

                      <button
                        type="button"
                        className="btn btn-ghost-danger btn-sm p-2"
                        onClick={() => setDeletingSuggestion(sug)}
                        title="Delete Suggestion"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SuggestionFormModal
        open={formOpen}
        suggestion={editingSuggestion}
        categories={categories}
        onClose={() => setFormOpen(false)}
        onCategoryCreated={loadCategoriesAndProjects}
        onSaved={(sug) => {
          if (selectedCategoryId && sug?.category_id && selectedCategoryId !== sug.category_id) {
            setSelectedCategoryId(sug.category_id);
          }
          if (search.trim()) {
            setSearch('');
          }
          loadSuggestions();
          loadCategoriesAndProjects();
        }}
      />

      <SuggestionLightboxModal
        suggestion={lightboxSuggestion}
        onClose={() => setLightboxSuggestion(null)}
        onAssign={(sug) => {
          setLightboxSuggestion(null);
          setAssigningSuggestion(sug);
        }}
      />

      <AssignSuggestionModal
        open={Boolean(assigningSuggestion)}
        suggestion={assigningSuggestion}
        projects={projects}
        onClose={() => setAssigningSuggestion(null)}
        onAssigned={loadSuggestions}
      />

      <ConfirmModal
        open={Boolean(deletingSuggestion)}
        title="Delete Design Suggestion"
        message={
          deletingSuggestion
            ? `Permanently delete "${deletingSuggestion.title}" and its ${
                deletingSuggestion.images?.length || 0
              } reference image(s)? Any project shortlists referencing it will also be removed.`
            : ''
        }
        loading={deletingBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingSuggestion(null)}
      />
    </div>
  );
}
