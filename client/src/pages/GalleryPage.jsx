import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Eye,
  History,
  Images,
  LayoutGrid,
  List as ListIcon,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
  Upload
} from 'lucide-react';
import { api } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { FOLDER_CATEGORIES } from '../utils/constants.js';
import { formatDate, formatFileSize, getFileContentUrl } from '../utils/format.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { AuthImage } from '../components/common/AuthImage.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { FileCard } from '../components/files/FileCard.jsx';
import { FilePreviewModal } from '../components/files/FilePreviewModal.jsx';
import { FileUploadModal } from '../components/files/FileUploadModal.jsx';
import { DesignRevisionsModal } from '../components/files/DesignRevisionsModal.jsx';

const peekInitialGallery = () => api.peek.gallery({ sort: 'newest', page: 1, limit: 24 });

export function GalleryPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [images, setImages] = useState(() => peekInitialGallery()?.images || []);
  const [availableTags, setAvailableTags] = useState(() => peekInitialGallery()?.availableTags || []);
  const [pagination, setPagination] = useState(
    () => peekInitialGallery()?.pagination || { page: 1, limit: 24, total: 0, totalPages: 1 }
  );
  const [clients, setClients] = useState(() => api.peek.clients()?.clients || []);
  const [projects, setProjects] = useState(() => api.peek.projects()?.projects || []);
  const [projectFolders, setProjectFolders] = useState([]);
  const [loading, setLoading] = useState(
    () => peekInitialGallery() === undefined || api.peek.projects() === undefined
  );

  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  const [clientId, setClientId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [folderId, setFolderId] = useState('');
  const [category, setCategory] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [recentOnly, setRecentOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState('newest');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState(null);
  const [revisionsFile, setRevisionsFile] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);
  const [storageInfo, setStorageInfo] = useState(null);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const filterBarRef = useRef(null);
  const filterBarTimerRef = useRef(null);
  const filterBarHoverRef = useRef(false);

  const openFilterBar = () => {
    if (filterBarTimerRef.current) {
      clearTimeout(filterBarTimerRef.current);
      filterBarTimerRef.current = null;
    }
    setFilterBarOpen(true);
  };

  const scheduleFilterBarClose = () => {
    if (filterBarTimerRef.current) clearTimeout(filterBarTimerRef.current);
    filterBarTimerRef.current = setTimeout(() => {
      filterBarTimerRef.current = null;
      const active = document.activeElement;
      if (filterBarRef.current && active && filterBarRef.current.contains(active)) return;
      if (filterBarHoverRef.current || showMoreFilters) return;
      setFilterBarOpen(false);
    }, 1200);
  };

  useEffect(() => () => {
    if (filterBarTimerRef.current) clearTimeout(filterBarTimerRef.current);
  }, []);

  useEffect(() => {
    if (!filterBarOpen) return;
    if (!showMoreFilters && !filterBarHoverRef.current) scheduleFilterBarClose();
  }, [showMoreFilters]);

  const filteredProjectOptions = useMemo(() => {
    if (!clientId) return projects;
    return projects.filter((p) => p.client_id === clientId);
  }, [projects, clientId]);

  const loadMetadata = useCallback(async () => {
    try {
      const [cRes, pRes, stRes] = await Promise.all([
        api.clients.list(),
        api.projects.list(),
        api.files.storageStatus()
      ]);
      setClients(cRes.clients || []);
      setProjects(pRes.projects || []);
      setStorageInfo(stRes || null);
    } catch (err) {
      toast.error(err.message);
    }
  }, [toast]);

  useEffect(() => {
    if (!projectId) {
      setProjectFolders([]);
      setFolderId('');
      return;
    }
    api.projects
      .listFolders(projectId)
      .then((res) => setProjectFolders(res.folders || []))
      .catch(() => setProjectFolders([]));
  }, [projectId]);

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadImages = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.files.gallery({
        client_id: clientId,
        project_id: projectId,
        folder_id: folderId,
        category,
        tag: selectedTag,
        favorite_only: favoriteOnly ? '1' : '',
        recent_only: recentOnly ? '1' : '',
        date_from: dateFrom,
        date_to: dateTo,
        sort,
        search,
        page,
        limit: 24
      });
      if (seq !== requestSeqRef.current) return;
      setImages(res.images || []);
      setAvailableTags(res.availableTags || []);
      setPagination(res.pagination || { page: 1, limit: 24, total: res.images?.length || 0, totalPages: 1 });
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [
    clientId,
    projectId,
    folderId,
    category,
    selectedTag,
    favoriteOnly,
    recentOnly,
    dateFrom,
    dateTo,
    sort,
    search,
    page,
    toast
  ]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadImages();
      return undefined;
    }
    const t = setTimeout(loadImages, 180);
    return () => clearTimeout(t);
  }, [loadImages]);

  const resetPageAndSet = (setter) => (val) => {
    setPage(1);
    setter(val);
  };

  const handleToggleFavorite = async (file) => {
    const nextFav = !file.is_favorite;
    setImages((prev) =>
      prev.map((img) => (img.id === file.id ? { ...img, is_favorite: nextFav } : img))
    );
    try {
      await api.files.update(file.id, { is_favorite: nextFav });
      toast.success(nextFav ? `Starred "${file.original_name}".` : `Unstarred "${file.original_name}".`);
      if (favoriteOnly && !nextFav) loadImages();
    } catch (err) {
      toast.error(err.message);
      loadImages();
    }
  };

  const handleDelete = async () => {
    if (!deletingFile) return;
    try {
      await api.files.remove(deletingFile.id);
      toast.success(`Moved "${deletingFile.original_name}" to Recycle Bin.`);
      setDeletingFile(null);
      loadImages();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const clearFilters = () => {
    setClientId('');
    setProjectId('');
    setFolderId('');
    setCategory('');
    setSelectedTag('');
    setFavoriteOnly(false);
    setRecentOnly(false);
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setSort('newest');
    setPage(1);
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h5 className="fw-semibold mb-0">Gallery</h5>
            <div className="text-muted-custom small">
              {pagination.total} image(s)
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <div className="btn-group">
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'grid' ? 'btn-gold' : 'btn-graphite'}`}
                onClick={() => setViewMode('grid')}
                title="Grid View"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'list' ? 'btn-gold' : 'btn-graphite'}`}
                onClick={() => setViewMode('list')}
                title="List View"
              >
                <ListIcon size={15} />
              </button>
            </div>
            <button
              type="button"
              className="btn btn-gold-outline btn-upload-animated d-inline-flex align-items-center gap-2"
              onClick={() => setUploadOpen(true)}
              disabled={projects.length === 0}
            >
              <Upload size={16} />
              Upload Images
            </button>
          </div>
        </div>

        {/* Quick Pills + Search & Select Filters: hidden when idle, slides in left to right */}
        <div
          ref={filterBarRef}
          className={`gallery-filter-wrap ${filterBarOpen ? 'is-open' : ''}`}
          onMouseEnter={() => {
            filterBarHoverRef.current = true;
            openFilterBar();
          }}
          onMouseLeave={() => {
            filterBarHoverRef.current = false;
            scheduleFilterBarClose();
          }}
          onFocusCapture={openFilterBar}
          onBlurCapture={(event) => {
            if (event.relatedTarget && filterBarRef.current?.contains(event.relatedTarget)) return;
            scheduleFilterBarClose();
          }}
        >
          <button
            type="button"
            className="gallery-filter-handle"
            aria-label="Show filters"
            aria-expanded={filterBarOpen}
            onClick={openFilterBar}
          >
            <span className="archi-toolbar-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>
          <div className="gallery-filter-inner">
          <div className="gallery-filter-body d-flex flex-column gap-3">
        {/* Quick Pills Row */}
        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
              favoriteOnly ? 'btn-gold' : 'btn-graphite'
            }`}
            onClick={() => {
              setPage(1);
              setFavoriteOnly((v) => !v);
            }}
          >
            <Star size={13} fill={favoriteOnly ? 'currentColor' : 'none'} /> Favorites
          </button>
          <button
            type="button"
            className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
              recentOnly ? 'btn-gold' : 'btn-graphite'
            }`}
            onClick={() => {
              setPage(1);
              setRecentOnly((v) => !v);
            }}
          >
            <Clock size={13} /> Recently Uploaded (30d)
          </button>

          {availableTags.slice(0, 8).map((tag) => (
            <button
              key={tag}
              type="button"
              className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                selectedTag === tag ? 'btn-gold' : 'btn-graphite'
              }`}
              style={{ fontSize: 12 }}
              onClick={() => {
                setPage(1);
                setSelectedTag((prev) => (prev === tag ? '' : tag));
              }}
            >
              <Tag size={11} /> {tag}
            </button>
          ))}

          {(clientId || projectId || folderId || category || selectedTag || favoriteOnly || recentOnly || dateFrom || dateTo || search) && (
            <button
              type="button"
              className="btn btn-link btn-sm text-gold text-decoration-none"
              onClick={clearFilters}
            >
              Reset All Filters
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm d-inline-flex align-items-center gap-1 ms-auto ${
              showMoreFilters || dateFrom || dateTo || selectedTag ? 'btn-gold-outline' : 'btn-graphite'
            }`}
            onClick={() => setShowMoreFilters((v) => !v)}
          >
            <SlidersHorizontal size={13} />
            <span>More Filters</span>
            {(dateFrom || dateTo || selectedTag) && (
              <span className="badge rounded-pill bg-warning text-dark ms-1" style={{ fontSize: 10 }}>
                {[dateFrom, dateTo, selectedTag].filter(Boolean).length}
              </span>
            )}
            {showMoreFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {/* Primary Search & Select Filters */}
        <div className="row g-2">
          <div className="col-12 col-md-4">
            <SearchInput
              value={search}
              onChange={(val) => {
                setPage(1);
                setSearch(val);
              }}
              placeholder="Search images..."
            />
          </div>
          <div className="col-6 col-sm-3 col-md-2">
            <select
              className="form-select"
              value={clientId}
              onChange={(e) => {
                setPage(1);
                setClientId(e.target.value);
                setProjectId('');
                setFolderId('');
              }}
            >
              <option value="">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name || c.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6 col-sm-3 col-md-2">
            <select
              className="form-select"
              value={projectId}
              onChange={(e) => {
                setPage(1);
                setProjectId(e.target.value);
                setFolderId('');
              }}
            >
              <option value="">All Projects</option>
              {filteredProjectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6 col-sm-3 col-md-2">
            {projectFolders.length > 0 ? (
              <select
                className="form-select"
                value={folderId}
                onChange={(e) => resetPageAndSet(setFolderId)(e.target.value)}
              >
                <option value="">All Project Folders</option>
                {projectFolders.map((pf) => (
                  <option key={pf.id} value={pf.id}>
                    {pf.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                className="form-select"
                value={category}
                onChange={(e) => resetPageAndSet(setCategory)(e.target.value)}
              >
                <option value="">All Categories</option>
                {FOLDER_CATEGORIES.map((fc) => (
                  <option key={fc.slug} value={fc.slug}>
                    {fc.label}
                  </option>
                ))}
                <option value="custom">Custom Folders</option>
              </select>
            )}
          </div>
          <div className="col-6 col-sm-3 col-md-2">
            <select
              className="form-select"
              value={sort}
              onChange={(e) => resetPageAndSet(setSort)(e.target.value)}
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
              <option value="name_desc">Sort: Name (Z–A)</option>
              <option value="category">Sort: Folder / Category</option>
              <option value="size_desc">Sort: Largest File Size</option>
            </select>
          </div>
        </div>

        {/* Optional Date Range + Tag Filter (Collapsible) */}
        {showMoreFilters && (
          <div className="row g-2 align-items-center pt-1">
            <div className="col-6 col-md-3">
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-dark border-secondary text-soft">From</span>
                <input
                  type="date"
                  className="form-control"
                  value={dateFrom}
                  onChange={(e) => resetPageAndSet(setDateFrom)(e.target.value)}
                />
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-dark border-secondary text-soft">To</span>
                <input
                  type="date"
                  className="form-control"
                  value={dateTo}
                  onChange={(e) => resetPageAndSet(setDateTo)(e.target.value)}
                />
              </div>
            </div>
            <div className="col-12 col-md-3">
              <select
                className="form-select form-select-sm"
                value={selectedTag}
                onChange={(e) => resetPageAndSet(setSelectedTag)(e.target.value)}
              >
                <option value="">Filter by Tag ({availableTags.length})</option>
                {availableTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
          </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-5 text-center text-soft">Loading...</div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={Images}
          title="No projects yet"
          description="Add a project before you upload images."
          actionLabel="Go to Projects"
          onAction={() => navigate('/projects')}
        />
      ) : images.length === 0 ? (
        <EmptyState
          icon={Images}
          title="No images found"
          description="Try a different search or filter."
          actionLabel={projects.length > 0 ? 'Upload Images' : undefined}
          onAction={() => setUploadOpen(true)}
        />
      ) : viewMode === 'grid' ? (
        <div className="row g-3">
          {images.map((img) => (
            <div key={img.id} className="col-12 col-sm-6 col-md-4 col-xl-3">
              <FileCard
                file={img}
                showProjectMeta
                onPreview={setPreviewFile}
                onDelete={setDeletingFile}
                onToggleFavorite={handleToggleFavorite}
                onRevisions={setRevisionsFile}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="lux-card overflow-hidden">
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Image</th>
                  <th>Client &amp; Project</th>
                  <th>Folder / Category</th>
                  <th>Tags &amp; Version</th>
                  <th>Date</th>
                  <th className="text-end">Size</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {images.map((img) => (
                  <tr key={img.id}>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <AuthImage
                          src={getFileContentUrl(img)}
                          version={img.active_revision_id || img.current_version || ''}
                          alt={img.original_name}
                          loading="lazy"
                          style={{
                            width: 48,
                            height: 36,
                            objectFit: 'cover',
                            borderRadius: 6,
                            border: '1px solid rgba(201,164,92,0.45)',
                            cursor: 'pointer'
                          }}
                          onClick={() => setPreviewFile(img)}
                        />
                        <span
                          className="fw-medium text-white text-truncate"
                          style={{ maxWidth: 190, cursor: 'pointer' }}
                          onClick={() => setPreviewFile(img)}
                        >
                          {img.original_name}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="small text-white">{img.client_name}</div>
                      <div className="text-gold" style={{ fontSize: 11 }}>{img.project_name}</div>
                    </td>
                    <td className="small text-soft">{img.folder_name}</td>
                    <td>
                      <div className="d-flex flex-wrap gap-1 align-items-center">
                        <span className="small text-gold fw-semibold">
                          v{img.current_version || 1}
                        </span>
                        {(img.tags || []).slice(0, 2).map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0 rounded-2"
                            style={{
                              background: 'rgba(201,164,92,0.16)',
                              border: '1px solid rgba(166,124,61,0.35)',
                              color: '#6b6257',
                              fontSize: 10.5
                            }}
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="small text-soft tabular-nums">{formatDate(img.created_at)}</td>
                    <td className="text-end small tabular-nums">{formatFileSize(img.file_size)}</td>
                    <td className="text-end">
                      <div className="d-inline-flex align-items-center gap-1">
                        <button
                          type="button"
                          className="btn btn-sm p-1 border-0"
                          style={{ color: img.is_favorite ? '#D8B875' : '#A8A29A' }}
                          onClick={() => handleToggleFavorite(img)}
                          title="Toggle Favorite"
                        >
                          <Star size={14} fill={img.is_favorite ? '#D8B875' : 'none'} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm p-1 text-gold border-0"
                          onClick={() => setRevisionsFile(img)}
                          title="Design Revisions"
                        >
                          <History size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm p-1 text-soft border-0"
                          onClick={() => setPreviewFile(img)}
                          title="Preview"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            api.files
                              .downloadContent(getFileContentUrl(img.id, true), img.original_name)
                              .catch((err) => toast.error(err.message || 'Download failed.'))
                          }
                          className="btn btn-sm p-1 text-soft border-0"
                          title="Download"
                        >
                          <Download size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm p-1 border-0"
                          style={{ color: '#d46262' }}
                          onClick={() => setDeletingFile(img)}
                          title="Move to Recycle Bin"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Server Pagination Controls */}
      {pagination.totalPages > 1 && (
        <div className="d-flex align-items-center justify-content-between lux-card p-3">
          <span className="small text-soft tabular-nums">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} images)
          </span>
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <button
              type="button"
              className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <FileUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        uploadMode="gallery"
        imageOnly
        projects={projects}
        defaultClientId={clientId}
        defaultProjectId={projectId}
        defaultCategory={category}
        title="Upload Images to Main Gallery & Project Folder"
        onPreviewFile={(file) => setPreviewFile(file)}
        onUploaded={(savedFiles, dest) => {
          if (search.trim()) setSearch('');
          if (favoriteOnly) setFavoriteOnly(false);
          if (selectedTag) setSelectedTag('');
          if (clientId && dest?.clientId && clientId !== dest.clientId) setClientId(dest.clientId);
          if (projectId && dest?.projectId && projectId !== dest.projectId) setProjectId(dest.projectId);
          if (category && dest?.folderCategory && category !== dest.folderCategory) {
            setCategory(dest.folderCategory);
          }
          setPage(1);
          if (savedFiles?.length) loadImages();
        }}
      />

      <FilePreviewModal
        file={previewFile}
        files={images}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onUpdated={() => loadImages()}
        onDeleted={() => loadImages()}
      />

      <DesignRevisionsModal
        open={Boolean(revisionsFile)}
        file={revisionsFile}
        onClose={() => setRevisionsFile(null)}
        onUpdated={loadImages}
      />

      <ConfirmModal
        open={Boolean(deletingFile)}
        title="Move Image to Recycle Bin"
        message={
          deletingFile
            ? `Move "${deletingFile.original_name}" (${deletingFile.project_name}) to the Recycle Bin? You can restore it anytime from Recycle Bin.`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        onConfirm={handleDelete}
        onClose={() => setDeletingFile(null)}
      />
    </div>
  );
}
