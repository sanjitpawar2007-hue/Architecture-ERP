import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  BellRing,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  Circle,
  CreditCard,
  Eye,
  FileDown,
  Folder,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Layers,
  Lightbulb,
  MapPin,
  Pencil,
  Plus,
  Presentation,
  Printer,
  Trash2,
  Upload
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { SUGGESTION_STATUSES } from '../utils/constants.js';
import {
  calculateProjectDuration,
  formatCurrency,
  formatDate,
  getFileContentUrl,
  getSuggestionImageUrl
} from '../utils/format.js';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { FileCard } from '../components/files/FileCard.jsx';
import { FilePreviewModal } from '../components/files/FilePreviewModal.jsx';
import { FileUploadModal } from '../components/files/FileUploadModal.jsx';
import { DesignRevisionsModal } from '../components/files/DesignRevisionsModal.jsx';
import { ProjectFormModal } from '../components/projects/ProjectFormModal.jsx';
import { MilestoneModal } from '../components/projects/MilestoneModal.jsx';
import { ReminderModal } from '../components/projects/ReminderModal.jsx';
import { ClientPresentationModal } from '../components/projects/ClientPresentationModal.jsx';
import { ProjectReportModal } from '../components/projects/ProjectReportModal.jsx';
import { PaymentFormModal } from '../components/payments/PaymentFormModal.jsx';
import { ReceiptInvoiceModal } from '../components/payments/ReceiptInvoiceModal.jsx';
import { SuggestionLightboxModal } from '../components/suggestions/SuggestionLightboxModal.jsx';

export function ProjectWorkspacePage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { currencySymbol, permissions } = useAuth();
  const canFinancial = Boolean(permissions?.canAccessFinancials);
  const canDelete = Boolean(permissions?.canDeleteRecords);
  const toast = useToast();

  const [workspace, setWorkspace] = useState(null);
  const [files, setFiles] = useState([]);
  const [projectSuggestions, setProjectSuggestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filesLoading, setFilesLoading] = useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);

  const [activeTab, setActiveTab] = useState('folders'); // 'folders' | 'suggestions' | 'timeline' | 'payments'
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [fileSearch, setFileSearch] = useState('');
  const [fileKindFilter, setFileKindFilter] = useState('');

  // Track latest file fetch to prevent stale async responses when switching folders fast
  const fileRequestSeqRef = useRef(0);
  const fileAbortRef = useRef(null);

  // Modals
  const [uploadOpen, setUploadOpen] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const coverInputRef = useRef(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [revisionsFile, setRevisionsFile] = useState(null);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);

  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState(null);
  const [deletingMilestone, setDeletingMilestone] = useState(null);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [deletingPayment, setDeletingPayment] = useState(null);
  const [receiptModal, setReceiptModal] = useState({ open: false, mode: 'receipt', payment: null });

  // Project Suggestions modal/lightbox state
  const [linkSuggestionOpen, setLinkSuggestionOpen] = useState(false);
  const [librarySuggestions, setLibrarySuggestions] = useState([]);
  const [chosenSugId, setChosenSugId] = useState('');
  const [chosenSugStatus, setChosenSugStatus] = useState('Suggested');
  const [chosenSugNotes, setChosenSugNotes] = useState('');
  const [linkingSug, setLinkingSug] = useState(false);
  const [sugLightbox, setSugLightbox] = useState(null);
  const [sugStatusFilter, setSugStatusFilter] = useState('');
  const [unlinkingSuggestion, setUnlinkingSuggestion] = useState(null);

  // Load workspace ONLY when project :id changes (never on folder click!)
  const fetchWorkspace = useCallback(
    async ({ silent = false } = {}) => {
      if (!id) return;
      if (!silent) {
        setLoading(true);
        setWorkspace(null);
        setFiles([]);
        setSelectedFolderId('');
      }
      try {
        const res = await api.projects.get(id);
        setWorkspace(res);
      } catch (err) {
        toast.error(err.message);
        navigate('/projects');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, toast, navigate]
  );

  useEffect(() => {
    fetchWorkspace({ silent: false });
  }, [fetchWorkspace]);

  // Sync active folder cleanly with URL `?folder=` (supports browser Back/Forward navigation!)
  const urlFolderParam = searchParams.get('folder') || '';
  useEffect(() => {
    const foldersList = workspace?.folders || [];
    if (!foldersList.length) return;

    if (urlFolderParam === 'ALL') {
      setSelectedFolderId('ALL');
    } else if (urlFolderParam && foldersList.some((f) => f.id === urlFolderParam)) {
      setSelectedFolderId(urlFolderParam);
    } else {
      setSelectedFolderId(foldersList[0].id);
    }
  }, [workspace, urlFolderParam]);

  // Fetch folder files cleanly with immediate clear + AbortController + sequence guard
  const fetchFolderFiles = useCallback(
    async (targetFolderId, queryText, kindFilter) => {
      if (!id || !targetFolderId) return;

      if (fileAbortRef.current) {
        fileAbortRef.current.abort();
      }
      const controller = new AbortController();
      fileAbortRef.current = controller;
      const reqSeq = ++fileRequestSeqRef.current;

      setFilesLoading(true);
      try {
        const res = await api.projects.listFiles(
          id,
          {
            folder_id: targetFolderId === 'ALL' ? '' : targetFolderId,
            search: queryText,
            file_kind: kindFilter
          },
          controller.signal
        );

        if (reqSeq !== fileRequestSeqRef.current) return;

        // Deduplicate defensively by file.id
        const uniqueMap = new Map();
        for (const item of res.files || []) {
          uniqueMap.set(item.id, item);
        }
        setFiles(Array.from(uniqueMap.values()));
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (reqSeq === fileRequestSeqRef.current) {
          toast.error(err.message);
        }
      } finally {
        if (reqSeq === fileRequestSeqRef.current) {
          setFilesLoading(false);
        }
      }
    },
    [id, toast]
  );

  // Immediately clear stale previous-folder files whenever folder changes, then fetch
  useEffect(() => {
    if (!selectedFolderId) return undefined;
    setFiles([]);
    const delay = fileSearch.trim() ? 180 : 0;
    const timer = setTimeout(() => {
      fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
    }, delay);

    return () => clearTimeout(timer);
  }, [selectedFolderId, fileSearch, fileKindFilter, fetchFolderFiles]);

  // Cleanup in-flight request on unmount
  useEffect(() => {
    return () => {
      if (fileAbortRef.current) fileAbortRef.current.abort();
    };
  }, []);

  const loadProjectSuggestions = useCallback(async () => {
    if (!id) return;
    setSuggestionsLoading(true);
    try {
      const res = await api.projects.listSuggestions(id);
      setProjectSuggestions(res.suggestions || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSuggestionsLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    if (activeTab === 'suggestions') {
      loadProjectSuggestions();
    }
  }, [activeTab, loadProjectSuggestions]);

  const activeFolder = useMemo(
    () => workspace?.folders?.find((f) => f.id === selectedFolderId) || null,
    [workspace, selectedFolderId]
  );

  const selectFolder = (folderId) => {
    if (folderId === selectedFolderId) return;
    setFiles([]);
    setFilesLoading(true);
    setSelectedFolderId(folderId);
    if (folderId === 'ALL') {
      setSearchParams({ folder: 'ALL' });
    } else if (folderId) {
      setSearchParams({ folder: folderId });
    } else {
      setSearchParams({});
    }
  };

  const handleCreateCustomFolder = async (e) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      const res = await api.projects.createFolder(id, newFolderName.trim());
      toast.success(`Created folder "${res.folder.name}".`);
      setNewFolderName('');
      setNewFolderOpen(false);
      await fetchWorkspace({ silent: true });
      selectFolder(res.folder.id);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async () => {
    if (!deletingFolder) return;
    try {
      await api.projects.deleteFolder(id, deletingFolder.id);
      toast.success(`Deleted folder "${deletingFolder.name}".`);
      setDeletingFolder(null);
      const nextFolderId = workspace.folders.find((f) => f.id !== deletingFolder.id)?.id || 'ALL';
      await fetchWorkspace({ silent: true });
      selectFolder(nextFolderId);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteFile = async () => {
    if (!deletingFile) return;
    try {
      await api.files.remove(deletingFile.id);
      toast.success(`Moved "${deletingFile.original_name}" to Recycle Bin.`);
      setDeletingFile(null);
      fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleFavorite = async (file) => {
    const next = !file.is_favorite;
    setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, is_favorite: next } : f)));
    try {
      await api.files.update(file.id, { is_favorite: next });
      toast.success(next ? `Starred "${file.original_name}".` : `Unstarred "${file.original_name}".`);
    } catch (err) {
      toast.error(err.message);
      fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
    }
  };

  const handleCoverFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file.');
      return;
    }
    const foldersList = workspace?.folders || [];
    const targetFolder =
      foldersList.find((f) => f.name === 'Exterior') || foldersList[0];
    if (!targetFolder) {
      toast.error('No project folder found.');
      return;
    }
    setCoverUploading(true);
    try {
      const fd = new FormData();
      fd.append('files', file);
      fd.append('drawing_type', 'Site Photo');
      const upRes = await api.projects.uploadFiles(id, targetFolder.id, fd);
      const uploaded = upRes.files?.[0];
      if (!uploaded) throw new Error('Upload failed. Please try again.');
      await api.projects.update(id, { cover_image_file_id: uploaded.id });
      toast.success('Site photo saved.');
      await fetchWorkspace({ silent: true });
      if (selectedFolderId === targetFolder.id || selectedFolderId === 'ALL') {
        fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCoverUploading(false);
    }
  };

  const handleToggleReminder = async (rem) => {
    const next = rem.status === 'Completed' ? 'Pending' : 'Completed';
    try {
      await api.reminders.update(rem.id, { status: next });
      toast.success(`Reminder marked ${next}.`);
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteReminder = async (remId) => {
    try {
      await api.reminders.remove(remId);
      toast.success('Reminder removed.');
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleMilestone = async (ms) => {
    const nextStatus = ms.status === 'Completed' ? 'In Progress' : 'Completed';
    try {
      await api.milestones.update(ms.id, { status: nextStatus });
      toast.success(`Milestone marked ${nextStatus}.`);
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteMilestone = async () => {
    if (!deletingMilestone) return;
    try {
      await api.milestones.remove(deletingMilestone.id);
      toast.success('Milestone removed.');
      setDeletingMilestone(null);
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletingPayment) return;
    try {
      await api.payments.remove(deletingPayment.id);
      toast.success(`Deleted payment record ${deletingPayment.receipt_number}.`);
      setDeletingPayment(null);
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openLinkSuggestionDialog = async () => {
    setLinkSuggestionOpen(true);
    try {
      const res = await api.suggestions.list();
      const list = res.suggestions || [];
      setLibrarySuggestions(list);
      setChosenSugId(list[0]?.id || '');
      setChosenSugStatus('Suggested');
      setChosenSugNotes('');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleLinkSuggestion = async (e) => {
    e.preventDefault();
    if (!chosenSugId) return;
    setLinkingSug(true);
    try {
      await api.suggestions.assign(chosenSugId, {
        project_id: id,
        status: chosenSugStatus,
        architect_notes: chosenSugNotes.trim()
      });
      toast.success('Linked design suggestion to this project.');
      setLinkSuggestionOpen(false);
      loadProjectSuggestions();
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLinkingSug(false);
    }
  };

  const handleSuggestionStatusChange = async (linkId, nextStatus) => {
    try {
      await api.projects.updateSuggestionLink(id, linkId, { status: nextStatus });
      toast.success(`Marked suggestion as ${nextStatus}.`);
      loadProjectSuggestions();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleUnlinkSuggestion = async () => {
    if (!unlinkingSuggestion) return;
    try {
      await api.projects.unlinkSuggestion(id, unlinkingSuggestion.linkId);
      toast.success('Suggestion removed from project.');
      setUnlinkingSuggestion(null);
      loadProjectSuggestions();
      fetchWorkspace({ silent: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading || !workspace) {
    return <div className="py-5 text-center text-soft">Loading...</div>;
  }

  const { project, folders, milestones, reminders = [], payments } = workspace;
  const projectSummaryForPayments = {
    project_id: project.id,
    project_code: project.project_code,
    project_name: project.name,
    project_status: project.status,
    total_amount: project.total_amount,
    received_amount: project.received_amount,
    pending_amount: project.pending_amount,
    payment_count: payments.length,
    payment_status:
      project.total_amount > 0 && project.pending_amount <= 0
        ? 'Paid in Full'
        : project.received_amount > 0
          ? 'Partial'
          : 'Unpaid',
    client_id: project.client_id,
    client_name: project.client_name,
    client_phone: project.client_phone,
    client_email: project.client_email,
    client_address: project.client_address
  };

  const filteredProjectSuggestions = sugStatusFilter
    ? projectSuggestions.filter((s) => s.link_status === sugStatusFilter)
    : projectSuggestions;

  return (
    <div className="d-flex flex-column gap-4">
      {/* Working Hierarchical Breadcrumb & Quick Actions */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <nav aria-label="breadcrumb" className="archi-breadcrumb">
          <Link to="/clients" className="archi-breadcrumb-link">
            Clients
          </Link>
          <ChevronRight size={14} className="text-muted-custom" />
          <Link to={`/clients/${project.client_id}`} className="archi-breadcrumb-link">
            {project.client_name}
          </Link>
          <ChevronRight size={14} className="text-muted-custom" />
          <button
            type="button"
            className="archi-breadcrumb-link"
            onClick={() => {
              setActiveTab('folders');
              selectFolder('ALL');
            }}
          >
            {project.name}
          </button>
          {activeTab === 'folders' && (
            <>
              <ChevronRight size={14} className="text-muted-custom" />
              <span className="archi-breadcrumb-current d-inline-flex align-items-center gap-1">
                <Folder size={14} className="text-gold" />
                {selectedFolderId === 'ALL' ? 'All Project Files' : activeFolder?.name || '...'}
              </span>
            </>
          )}
          {activeTab === 'suggestions' && (
            <>
              <ChevronRight size={14} className="text-muted-custom" />
              <span className="archi-breadcrumb-current">Suggested Designs</span>
            </>
          )}
        </nav>

        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setPresentationOpen(true)}
          >
            <Presentation size={14} /> Presentation Mode
          </button>
          <button
            type="button"
            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setReportModalOpen(true)}
          >
            <FileDown size={14} /> Generate Project Report
          </button>
          <button
            type="button"
            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setEditProjectOpen(true)}
          >
            <Pencil size={14} /> Edit Project
          </button>
          <button
            type="button"
            className="btn btn-gold-outline btn-upload-animated btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setUploadOpen(true)}
          >
            <Upload size={14} /> Upload Files
          </button>
        </div>
      </div>

      {/* Project Hero Banner */}
      <div className="lux-card marble-project-overview p-4">
        <div className="row g-4 align-items-center">
          <div className="col-md-4 col-lg-3">
            <div className="project-thumb-wrap" style={{ position: 'relative' }}>
              {project.cover_image_file_id ? (
                <img src={getFileContentUrl(project.cover_image_file_id)} alt={project.name} />
              ) : (
                <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-2 text-muted-custom small">
                  <Camera size={22} className="text-gold" />
                  No Site Photo
                </div>
              )}
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="d-none"
                onChange={handleCoverFileChange}
              />
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                style={{ position: 'absolute', bottom: 10, right: 10 }}
                disabled={coverUploading}
                onClick={() => coverInputRef.current?.click()}
              >
                {coverUploading ? <ButtonSpinner size={13} /> : <Camera size={13} />}
                {coverUploading
                  ? 'Saving...'
                  : project.cover_image_file_id
                    ? 'Change Photo'
                    : 'Add Site Photo'}
              </button>
            </div>
          </div>

          <div className="col-md-8 col-lg-9">
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <span className="small fw-semibold text-gold">{project.project_code}</span>
              <StatusBadge status={project.status} />
              <span
                className="status-pill"
                style={{
                  background: 'rgba(214,180,119,0.09)',
                  border: '1px solid rgba(140,107,61,0.45)',
                  color: '#e9decb'
                }}
              >
                <FolderLock size={12} className="text-gold" /> Private Workspace
              </span>
            </div>

            <h3 className="fw-bold mb-1">{project.name}</h3>
            <div className="d-flex flex-wrap gap-3 small text-soft mb-3">
              <span>
                Client:{' '}
                <Link to={`/clients/${project.client_id}`} className="text-white fw-semibold text-decoration-none">
                  {project.client_name}
                </Link>
              </span>
              <span className="d-inline-flex align-items-center gap-1">
                <MapPin size={13} className="text-gold" /> {project.location || 'Location TBD'}
              </span>
              <span>
                Timeline: {formatDate(project.start_date)} → {formatDate(project.expected_completion_date)} (
                {calculateProjectDuration(project.start_date, project.expected_completion_date)})
              </span>
            </div>

            <div className="row g-2">
              {canFinancial && (
                <>
                  <div className="col-6 col-sm-3">
                    <div className="lux-surface p-2 px-3">
                      <div className="text-muted-custom" style={{ fontSize: 11 }}>Contract Value</div>
                      <div className="fw-bold tabular-nums">
                        {formatCurrency(project.total_amount, currencySymbol)}
                      </div>
                    </div>
                  </div>
                  <div className="col-6 col-sm-3">
                    <div className="lux-surface p-2 px-3">
                      <div className="text-muted-custom" style={{ fontSize: 11 }}>Amount Received</div>
                      <div className="fw-bold tabular-nums" style={{ color: '#34c27f' }}>
                        {formatCurrency(project.received_amount, currencySymbol)}
                      </div>
                    </div>
                  </div>
                  <div className="col-6 col-sm-3">
                    <div className="lux-surface p-2 px-3">
                      <div className="text-muted-custom" style={{ fontSize: 11 }}>Remaining Balance</div>
                      <div className="fw-bold tabular-nums text-gold">
                        {formatCurrency(project.pending_amount, currencySymbol)}
                      </div>
                    </div>
                  </div>
                </>
              )}
              <div className={canFinancial ? 'col-6 col-sm-3' : 'col-12 col-sm-6'}>
                <div className="lux-surface p-2 px-3">
                  <div className="text-muted-custom" style={{ fontSize: 11 }}>Folders / Milestones</div>
                  <div className="fw-bold tabular-nums">
                    {folders.length} folders · {milestones.length} milestones
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Workspace Navigation Tabs */}
      <div className="d-flex flex-wrap gap-2">
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'folders' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('folders')}
        >
          <Layers size={15} />
          Project Folders & Files ({folders.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'suggestions' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('suggestions')}
        >
          <Lightbulb size={15} />
          Suggested Designs ({project.suggestion_count || projectSuggestions.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'timeline' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('timeline')}
        >
          <CalendarClock size={15} />
          Timeline & Milestones ({milestones.length})
        </button>
        {canFinancial && (
          <button
            type="button"
            className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
              activeTab === 'payments' ? 'btn-gold' : 'btn-gold-outline'
            }`}
            onClick={() => setActiveTab('payments')}
          >
            <CreditCard size={15} />
            Payments & Invoice ({payments.length})
          </button>
        )}
      </div>

      {/* TAB 1: ISOLATED PROJECT FOLDERS & FILES */}
      {activeTab === 'folders' && (
        <div className="row g-4">
          {/* Folder Tree Sidebar */}
          <div className="col-12 col-lg-4 col-xl-3">
            <div className="lux-card p-3">
              <div className="d-flex align-items-center justify-content-between mb-2 px-1">
                <span className="small fw-semibold text-gold text-uppercase">Project Folders</span>
                <button
                  type="button"
                  className="btn btn-gold-outline btn-sm py-1 px-2 d-inline-flex align-items-center gap-1"
                  onClick={() => setNewFolderOpen((v) => !v)}
                  title="Create Custom Folder"
                >
                  <FolderPlus size={14} /> Custom
                </button>
              </div>

              {newFolderOpen && (
                <form onSubmit={handleCreateCustomFolder} className="mb-3 d-flex gap-2">
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Folder name..."
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                    disabled={creatingFolder}
                  >
                    {creatingFolder && <ButtonSpinner size={12} />}
                    <span>{creatingFolder ? 'Adding...' : 'Add'}</span>
                  </button>
                </form>
              )}

              <div className="d-flex flex-column gap-1">
                <button
                  type="button"
                  className={`folder-pill-btn ${selectedFolderId === 'ALL' ? 'active' : ''}`}
                  onClick={() => selectFolder('ALL')}
                >
                  <span className="d-flex align-items-center gap-2 text-truncate">
                    <FolderOpen size={16} className="text-gold flex-shrink-0" />
                    <span>All Project Files</span>
                  </span>
                  <span className="small tabular-nums opacity-75">
                    {folders.reduce((s, f) => s + Number(f.file_count || 0), 0)}
                  </span>
                </button>

                {folders.map((folder) => {
                  const isActive = selectedFolderId === folder.id;
                  return (
                    <div key={folder.id} className="d-flex align-items-center gap-1">
                      <button
                        type="button"
                        className={`folder-pill-btn flex-grow-1 ${isActive ? 'active' : ''}`}
                        onClick={() => selectFolder(folder.id)}
                      >
                        <span className="d-flex align-items-center gap-2 text-truncate">
                          {isActive ? (
                            <FolderOpen size={16} className="text-gold flex-shrink-0" />
                          ) : (
                            <Folder size={16} className="text-gold flex-shrink-0" />
                          )}
                          <span className="text-truncate">{folder.name}</span>
                        </span>
                        <span className="small tabular-nums opacity-75">{folder.file_count}</span>
                      </button>
                      {!folder.is_default && canDelete && (
                        <button
                          type="button"
                          className="btn btn-sm p-1 text-soft border-0"
                          onClick={() => setDeletingFolder(folder)}
                          title="Delete custom folder"
                        >
                          <Trash2 size={13} style={{ color: '#d46262' }} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Active Folder Files Grid */}
          <div className="col-12 col-lg-8 col-xl-9">
            <div className="lux-card p-3 p-md-4">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
                <div>
                  <h5 className="fw-semibold mb-0 d-flex align-items-center gap-2">
                    <FolderOpen size={19} className="text-gold" />
                    <span>
                      {selectedFolderId === 'ALL'
                        ? `All Files — ${project.name}`
                        : activeFolder?.name || 'Select a Folder'}
                    </span>
                  </h5>
                  <div className="text-muted-custom small mt-1">
                    {project.client_name} → {project.name} →{' '}
                    <span className="text-gold">
                      {selectedFolderId === 'ALL' ? 'All Folders' : activeFolder?.name}
                    </span>
                  </div>
                </div>

                <div className="d-flex flex-wrap align-items-center gap-2">
                  <SearchInput
                    value={fileSearch}
                    onChange={setFileSearch}
                    placeholder="Search files in folder..."
                  />
                  <select
                    className="form-select"
                    style={{ width: 145 }}
                    value={fileKindFilter}
                    onChange={(e) => setFileKindFilter(e.target.value)}
                  >
                    <option value="">All Formats</option>
                    <option value="image">Images</option>
                    <option value="pdf">PDFs</option>
                    <option value="video">Videos</option>
                    <option value="document">Documents</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-gold-outline btn-upload-animated d-inline-flex align-items-center gap-2"
                    onClick={() => setUploadOpen(true)}
                  >
                    <Upload size={15} />
                    {activeFolder ? `Upload to ${activeFolder.name}` : 'Upload Files'}
                  </button>
                </div>
              </div>

              {filesLoading ? (
                <div className="py-5 text-center text-soft">
                  Loading {activeFolder?.name || 'folder'} files...
                </div>
              ) : files.length === 0 ? (
                <EmptyState
                  icon={Folder}
                  title={`No files in "${activeFolder?.name || 'this folder'}" yet`}
                  description={`Upload files to ${activeFolder?.name || 'this folder'}.`}
                  actionLabel="Upload Files Here"
                  onAction={() => setUploadOpen(true)}
                />
              ) : (
                <div className="row g-3">
                  {files.map((file) => (
                    <div key={file.id} className="col-12 col-sm-6 col-xl-4">
                      <FileCard
                        file={file}
                        onPreview={setPreviewFile}
                        onDelete={setDeletingFile}
                        onToggleFavorite={handleToggleFavorite}
                        onRevisions={setRevisionsFile}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT-PROJECT SUGGESTED DESIGNS */}
      {activeTab === 'suggestions' && (
        <div className="lux-card p-3 p-md-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
            <div>
              <h5 className="fw-semibold mb-1">
                {project.client_name} → {project.name} → Suggested Designs
              </h5>
              <div className="text-muted-custom small">
                Designs linked from Design Suggestions
              </div>
            </div>

            <div className="d-flex flex-wrap align-items-center gap-2">
              <select
                className="form-select form-select-sm"
                style={{ width: 170 }}
                value={sugStatusFilter}
                onChange={(e) => setSugStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                {SUGGESTION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                onClick={openLinkSuggestionDialog}
              >
                <Plus size={15} /> Link Design Suggestion
              </button>
            </div>
          </div>

          {suggestionsLoading ? (
            <div className="py-5 text-center text-soft">Loading...</div>
          ) : filteredProjectSuggestions.length === 0 ? (
            <EmptyState
              icon={Lightbulb}
              title="No designs linked yet"
              description="Link designs from Design Suggestions to shortlist them here."
              actionLabel="Link Design Suggestion"
              onAction={openLinkSuggestionDialog}
            />
          ) : (
            <div className="row g-3">
              {filteredProjectSuggestions.map((sug) => {
                const cover = sug.images?.[0] || null;
                return (
                  <div key={sug.link_id} className="col-12 col-md-6 col-xl-4">
                    <div className="lux-surface p-3 h-100 d-flex flex-column gap-3">
                      <div
                        className="gold-frame-thumb"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSugLightbox(sug)}
                      >
                        {cover ? (
                          <img src={getSuggestionImageUrl(cover.id)} alt={sug.title} />
                        ) : (
                          <div className="w-100 h-100 d-flex align-items-center justify-content-center text-muted-custom small">
                            No Image
                          </div>
                        )}
                        <div className="position-absolute top-0 start-0 m-2">
                          <span
                            className="px-2 py-1 rounded-2 small fw-semibold"
                            style={{
                              background: 'rgba(11,11,11,0.86)',
                              border: '1px solid #8c6b3d',
                              color: '#d6b477',
                              fontSize: 10.5
                            }}
                          >
                            {sug.category_name}
                          </span>
                        </div>
                        <div className="position-absolute top-0 end-0 m-2">
                          <StatusBadge status={sug.link_status} />
                        </div>
                      </div>

                      <div>
                        <h6 className="fw-semibold text-white mb-1">{sug.title}</h6>
                        {sug.description && (
                          <div className="small text-soft mb-2">{sug.description}</div>
                        )}
                        {sug.architect_notes && (
                          <div className="small text-beige fst-italic">
                            Note: {sug.architect_notes}
                          </div>
                        )}
                      </div>

                      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 mt-auto border-top" style={{ borderColor: 'rgba(140,107,61,0.25)' }}>
                        <select
                          className="form-select form-select-sm"
                          style={{ width: 135 }}
                          value={sug.link_status}
                          onChange={(e) =>
                            handleSuggestionStatusChange(sug.link_id, e.target.value)
                          }
                        >
                          {SUGGESTION_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <div className="d-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-graphite btn-sm p-2"
                            onClick={() => setSugLightbox(sug)}
                            title="Preview Full-Screen"
                          >
                            <Eye size={14} className="text-gold" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost-danger btn-sm p-2"
                            onClick={() =>
                              setUnlinkingSuggestion({ linkId: sug.link_id, title: sug.title })
                            }
                            title="Remove from Project"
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
        </div>
      )}

      {/* TAB 3: TIMELINE, MILESTONES & REMINDERS */}
      {activeTab === 'timeline' && (
        <div className="d-flex flex-column gap-4">
        <div className="lux-card p-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
            <div>
              <h5 className="fw-semibold mb-1">Schedule &amp; Milestones</h5>
              <div className="text-soft small">
                Start: {formatDate(project.start_date)} · Expected Completion:{' '}
                {formatDate(project.expected_completion_date)}
                {project.actual_completion_date
                  ? ` · Actual Completion: ${formatDate(project.actual_completion_date)}`
                  : ''}
              </div>
            </div>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                onClick={() => {
                  setEditingReminder(null);
                  setReminderModalOpen(true);
                }}
              >
                <BellRing size={14} /> Add Reminder
              </button>
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                onClick={() => {
                  setEditingMilestone(null);
                  setMilestoneModalOpen(true);
                }}
              >
                <Plus size={15} /> Add Milestone
              </button>
            </div>
          </div>

          {project.notes && (
            <div className="lux-surface p-3 mb-4 small text-soft">
              <strong className="text-gold">Project Notes: </strong>
              {project.notes}
            </div>
          )}

          {milestones.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No milestones added yet"
              description="Add key dates like design sign-off and handover."
              actionLabel="Add First Milestone"
              onAction={() => {
                setEditingMilestone(null);
                setMilestoneModalOpen(true);
              }}
            />
          ) : (
            <div className="d-flex flex-column gap-2">
              {milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="lux-surface p-3 d-flex flex-wrap align-items-center justify-content-between gap-3"
                >
                  <div className="d-flex align-items-start gap-3">
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 mt-1"
                      onClick={() => handleToggleMilestone(ms)}
                      title="Toggle completed"
                    >
                      {ms.status === 'Completed' ? (
                        <CheckCircle2 size={20} style={{ color: '#34c27f' }} />
                      ) : (
                        <Circle size={20} className="text-muted-custom" />
                      )}
                    </button>
                    <div>
                      <div
                        className={`fw-semibold ${
                          ms.status === 'Completed' ? 'text-decoration-line-through text-soft' : 'text-white'
                        }`}
                      >
                        {ms.title}
                      </div>
                      {ms.description && <div className="small text-soft mt-1">{ms.description}</div>}
                      <div className="small text-muted-custom mt-1">
                        Due: {formatDate(ms.due_date)}
                        {ms.completed_at ? ` · Completed: ${formatDate(ms.completed_at)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="d-flex align-items-center gap-2">
                    <StatusBadge status={ms.status} />
                    <button
                      type="button"
                      className="btn btn-graphite btn-sm p-2"
                      onClick={() => {
                        setEditingMilestone(ms);
                        setMilestoneModalOpen(true);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-danger btn-sm p-2"
                      onClick={() => setDeletingMilestone(ms)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Project Reminders Section */}
        <div className="lux-card p-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <h6 className="fw-semibold mb-0 d-flex align-items-center gap-2">
                <BellRing size={16} className="text-gold" /> Project Reminders ({reminders.length})
              </h6>
              <div className="text-muted-custom small">
                Site visits and follow-ups
              </div>
            </div>
            <button
              type="button"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
              onClick={() => {
                setEditingReminder(null);
                setReminderModalOpen(true);
              }}
            >
              <Plus size={14} /> Schedule Reminder
            </button>
          </div>

          {reminders.length === 0 ? (
            <div className="text-soft small py-3 text-center">
              No reminders scheduled for this project yet.
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              {reminders.map((rem) => (
                <div
                  key={rem.id}
                  className="lux-surface p-3 d-flex flex-wrap align-items-center justify-content-between gap-3"
                >
                  <div className="d-flex align-items-start gap-3">
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 mt-1"
                      onClick={() => handleToggleReminder(rem)}
                    >
                      {rem.status === 'Completed' ? (
                        <CheckCircle2 size={18} style={{ color: '#34c27f' }} />
                      ) : (
                        <Circle size={18} className="text-gold" />
                      )}
                    </button>
                    <div>
                      <div
                        className={`fw-semibold ${
                          rem.status === 'Completed' ? 'text-decoration-line-through text-soft' : 'text-white'
                        }`}
                      >
                        {rem.title}
                      </div>
                      {rem.description && <div className="small text-soft mt-1">{rem.description}</div>}
                      <div className="small text-muted-custom mt-1">
                        Due: {formatDate(rem.due_date)} {rem.due_time || '09:00'}
                      </div>
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-2">
                    <StatusBadge status={rem.priority} />
                    <StatusBadge status={rem.status} />
                    <button
                      type="button"
                      className="btn btn-graphite btn-sm p-2"
                      onClick={() => {
                        setEditingReminder(rem);
                        setReminderModalOpen(true);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-danger btn-sm p-2"
                      onClick={() => handleDeleteReminder(rem.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        </div>
      )}

      {/* TAB 4: PROJECT PAYMENTS & INVOICE */}
      {activeTab === 'payments' && (
        <div className="lux-card overflow-hidden">
          <div
            className="p-4 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-3"
            style={{ borderColor: 'rgba(140,107,61,0.3)' }}
          >
            <div>
              <h5 className="fw-semibold mb-1">Project Payments</h5>
              <div className="small text-soft tabular-nums">
                Total: {formatCurrency(project.total_amount, currencySymbol)} · Advance:{' '}
                <span className="text-white">
                  {formatCurrency(project.advance_amount, currencySymbol)}
                </span>{' '}
                · Installments:{' '}
                <span className="text-white">
                  {formatCurrency(project.installment_amount, currencySymbol)}
                </span>{' '}
                · Received:{' '}
                <span style={{ color: '#34c27f' }}>
                  {formatCurrency(project.received_amount, currencySymbol)}
                </span>{' '}
                · Remaining:{' '}
                <span className="text-gold">{formatCurrency(project.pending_amount, currencySymbol)}</span>
              </div>
            </div>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                onClick={() =>
                  setReceiptModal({ open: true, mode: 'invoice', payment: null })
                }
              >
                <Printer size={14} /> Project Invoice
              </button>
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                onClick={() => {
                  setEditingPayment(null);
                  setPaymentModalOpen(true);
                }}
              >
                <Plus size={14} /> Record Payment
              </button>
            </div>
          </div>

          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Method / Ref</th>
                  <th>Status</th>
                  <th className="text-end">Amount</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center text-soft py-4">
                      No payments recorded for this project yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((pay) => (
                    <tr key={pay.id}>
                      <td className="fw-medium text-gold tabular-nums">{pay.receipt_number}</td>
                      <td>{pay.payment_type}</td>
                      <td className="tabular-nums">{formatDate(pay.payment_date)}</td>
                      <td className="small text-soft">
                        {pay.payment_method}
                        {pay.transaction_ref ? ` · ${pay.transaction_ref}` : ''}
                      </td>
                      <td>
                        <StatusBadge status={pay.status} />
                      </td>
                      <td className="text-end fw-semibold tabular-nums">
                        {formatCurrency(pay.amount, currencySymbol)}
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex align-items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-graphite btn-sm p-2"
                            onClick={() => {
                              setEditingPayment(pay);
                              setPaymentModalOpen(true);
                            }}
                            title="Edit Payment Record"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                            onClick={() =>
                              setReceiptModal({
                                open: true,
                                mode: 'receipt',
                                payment: {
                                  ...pay,
                                  client_name: project.client_name,
                                  client_phone: project.client_phone,
                                  client_email: project.client_email,
                                  client_address: project.client_address,
                                  project_name: project.name,
                                  project_code: project.project_code
                                }
                              })
                            }
                          >
                            <Printer size={13} /> Print
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost-danger btn-sm p-2"
                            onClick={() => setDeletingPayment(pay)}
                            title="Delete Payment Record"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Link Existing Design Suggestion Modal */}
      {linkSuggestionOpen && (
        <div className="lux-modal-backdrop" onClick={() => setLinkSuggestionOpen(false)}>
          <div
            className="lux-modal-dialog"
            style={{ maxWidth: 520 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lux-modal-header">
              <div className="d-flex align-items-center gap-2">
                <Lightbulb size={18} className="text-gold" />
                <h6 className="mb-0 fw-semibold">Link Suggestion to {project.name}</h6>
              </div>
              <button
                type="button"
                className="btn btn-sm p-1 text-soft border-0"
                onClick={() => setLinkSuggestionOpen(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleLinkSuggestion}>
              <div className="lux-modal-body d-flex flex-column gap-3">
                {librarySuggestions.length === 0 ? (
                  <div className="text-soft small">
                    No suggestions in library yet.{' '}
                    <Link to="/suggestions" className="text-gold">
                      Create a Design Suggestion first
                    </Link>
                    .
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="form-label">Select Design Suggestion *</label>
                      <select
                        className="form-select"
                        value={chosenSugId}
                        onChange={(e) => setChosenSugId(e.target.value)}
                        required
                      >
                        {librarySuggestions.map((s) => (
                          <option key={s.id} value={s.id}>
                            [{s.category_name}] {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="form-label">Status</label>
                      <select
                        className="form-select"
                        value={chosenSugStatus}
                        onChange={(e) => setChosenSugStatus(e.target.value)}
                      >
                        {SUGGESTION_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="form-label">Presentation Notes</label>
                      <textarea
                        className="form-control"
                        rows={3}
                        value={chosenSugNotes}
                        onChange={(e) => setChosenSugNotes(e.target.value)}
                        placeholder="Room location or client discussion notes..."
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="lux-modal-footer">
                <button
                  type="button"
                  className="btn btn-graphite"
                  onClick={() => setLinkSuggestionOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-gold d-inline-flex align-items-center gap-2"
                  disabled={linkingSug || !librarySuggestions.length}
                >
                  {linkingSug && <ButtonSpinner size={14} />}
                  <span>{linkingSug ? 'Linking...' : 'Link to Project'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* File Upload Modal */}
      <FileUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        fixedProject={project}
        fixedFolder={selectedFolderId && selectedFolderId !== 'ALL' ? activeFolder : null}
        onPreviewFile={(file) => setPreviewFile(file)}
        onUploaded={(savedFiles, dest) => {
          const targetFolder = dest?.folderId || selectedFolderId;
          if (fileSearch.trim()) setFileSearch('');
          if (fileKindFilter && savedFiles?.[0]?.file_kind && savedFiles[0].file_kind !== fileKindFilter) {
            setFileKindFilter('');
          }
          if (targetFolder && targetFolder !== selectedFolderId) {
            selectFolder(targetFolder);
          } else {
            fetchFolderFiles(targetFolder, '', '');
          }
          fetchWorkspace({ silent: true });
        }}
      />

      <FilePreviewModal
        file={previewFile}
        files={files}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onUpdated={() => {
          fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
          fetchWorkspace({ silent: true });
        }}
        onDeleted={() => {
          fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
          fetchWorkspace({ silent: true });
        }}
      />

      <SuggestionLightboxModal
        suggestion={sugLightbox}
        onClose={() => setSugLightbox(null)}
      />

      <ProjectFormModal
        open={editProjectOpen}
        project={project}
        clients={[{ id: project.client_id, full_name: project.client_name }]}
        onClose={() => setEditProjectOpen(false)}
        onSaved={() => fetchWorkspace({ silent: true })}
      />

      <MilestoneModal
        open={milestoneModalOpen}
        projectId={project.id}
        milestone={editingMilestone}
        onClose={() => setMilestoneModalOpen(false)}
        onSaved={() => fetchWorkspace({ silent: true })}
      />

      <ReminderModal
        open={reminderModalOpen}
        projectId={project.id}
        reminder={editingReminder}
        onClose={() => setReminderModalOpen(false)}
        onSaved={() => fetchWorkspace({ silent: true })}
      />

      <DesignRevisionsModal
        open={Boolean(revisionsFile)}
        file={revisionsFile}
        onClose={() => setRevisionsFile(null)}
        onUpdated={() => {
          fetchFolderFiles(selectedFolderId, fileSearch, fileKindFilter);
          fetchWorkspace({ silent: true });
        }}
      />

      <ClientPresentationModal
        open={presentationOpen}
        projectId={project.id}
        onClose={() => setPresentationOpen(false)}
      />

      <ProjectReportModal
        open={reportModalOpen}
        project={project}
        folders={folders}
        onClose={() => setReportModalOpen(false)}
      />

      <PaymentFormModal
        open={paymentModalOpen}
        payment={editingPayment}
        projectSummaries={[projectSummaryForPayments]}
        defaultProjectId={project.id}
        onClose={() => {
          setPaymentModalOpen(false);
          setEditingPayment(null);
        }}
        onSaved={() => fetchWorkspace({ silent: true })}
      />

      <ReceiptInvoiceModal
        open={receiptModal.open}
        mode={receiptModal.mode}
        payment={receiptModal.payment}
        summary={projectSummaryForPayments}
        onClose={() => setReceiptModal({ open: false, mode: 'receipt', payment: null })}
      />

      <ConfirmModal
        open={Boolean(deletingFolder)}
        title="Move Folder to Recycle Bin"
        message={
          deletingFolder
            ? `Move folder "${deletingFolder.name}" to Recycle Bin? It has ${deletingFolder.file_count} file(s).`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        onConfirm={handleDeleteFolder}
        onClose={() => setDeletingFolder(null)}
      />

      <ConfirmModal
        open={Boolean(deletingFile)}
        title="Move File to Recycle Bin"
        message={
          deletingFile
            ? `Move "${deletingFile.original_name}" to the Recycle Bin? It can be restored to this folder later.`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        onConfirm={handleDeleteFile}
        onClose={() => setDeletingFile(null)}
      />

      <ConfirmModal
        open={Boolean(deletingPayment)}
        title="Move Payment to Recycle Bin"
        message={
          deletingPayment
            ? `Move payment ${deletingPayment.receipt_number} (${formatCurrency(
                deletingPayment.amount,
                currencySymbol
              )}) to Recycle Bin? You can restore it later.`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        onConfirm={handleDeletePayment}
        onClose={() => setDeletingPayment(null)}
      />

      <ConfirmModal
        open={Boolean(deletingMilestone)}
        title="Move Milestone to Recycle Bin"
        message={
          deletingMilestone
            ? `Move milestone "${deletingMilestone.title}" to Recycle Bin? You can restore it later.`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        onConfirm={handleDeleteMilestone}
        onClose={() => setDeletingMilestone(null)}
      />

      <ConfirmModal
        open={Boolean(unlinkingSuggestion)}
        title="Remove Suggestion from Project"
        message={
          unlinkingSuggestion
            ? `Remove "${unlinkingSuggestion.title}" from this project? It stays in Design Suggestions.`
            : ''
        }
        confirmLabel="Remove"
        onConfirm={handleUnlinkSuggestion}
        onClose={() => setUnlinkingSuggestion(null)}
      />
    </div>
  );
}
