import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Presentation,
  Save,
  Square,
  Trash2,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { resolveApiUrl } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { AuthImage } from '../common/AuthImage.jsx';

export function ClientPresentationModal({ open, projectId, onClose }) {
  const toast = useToast();
  const stageRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState(null);
  const [allSlides, setAllSlides] = useState([]);
  const [savedDecks, setSavedDecks] = useState([]);

  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [deckTitle, setDeckTitle] = useState('');
  const [savingDeck, setSavingDeck] = useState(false);

  // Slideshow playback state
  const [playingSlideshow, setPlayingSlideshow] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [intervalSec, setIntervalSec] = useState(5);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const loadCandidates = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [candRes, decksRes] = await Promise.all([
        api.projects.presentationCandidates(projectId),
        api.projects.listPresentations(projectId)
      ]);
      setProject(candRes.project);
      const slides = candRes.slides || [];
      setAllSlides(slides);
      setSavedDecks(decksRes.presentations || []);
      setSelectedKeys(new Set(slides.map((s) => s.slide_key)));
      setDeckTitle(`${candRes.project?.name || 'Project'} — Client Showcase`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [projectId, toast]);

  useEffect(() => {
    if (open) {
      setPlayingSlideshow(false);
      setAutoAdvance(false);
      setActiveIndex(0);
      loadCandidates();
    }
  }, [open, loadCandidates]);

  const activeDeckSlides = allSlides.filter((s) => selectedKeys.has(s.slide_key));

  // Keyboard navigation during slideshow
  useEffect(() => {
    if (!open || !playingSlideshow) return undefined;
    const onKey = (e) => {
      if (e.key === 'ArrowRight') {
        setActiveIndex((idx) => (idx + 1) % Math.max(activeDeckSlides.length, 1));
      } else if (e.key === 'ArrowLeft') {
        setActiveIndex((idx) =>
          idx <= 0 ? Math.max(activeDeckSlides.length - 1, 0) : idx - 1
        );
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoAdvance((v) => !v);
      } else if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          setPlayingSlideshow(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, playingSlideshow, activeDeckSlides.length]);

  // Auto-advance timer
  useEffect(() => {
    if (!open || !playingSlideshow || !autoAdvance || activeDeckSlides.length <= 1) {
      return undefined;
    }
    const timer = setInterval(() => {
      setActiveIndex((idx) => (idx + 1) % activeDeckSlides.length);
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [open, playingSlideshow, autoAdvance, intervalSec, activeDeckSlides.length]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  if (!open) return null;

  const categories = ['ALL', ...Array.from(new Set(allSlides.map((s) => s.category)))];
  const visiblePool =
    categoryFilter === 'ALL'
      ? allSlides
      : allSlides.filter((s) => s.category === categoryFilter);

  const toggleSlide = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveDeck = async () => {
    if (!deckTitle.trim() || !activeDeckSlides.length) {
      toast.error('Enter a title and select at least one image.');
      return;
    }
    setSavingDeck(true);
    try {
      await api.projects.createPresentation(projectId, {
        title: deckTitle.trim(),
        selected_items: activeDeckSlides.map((s) => ({
          kind: s.kind,
          id: s.id,
          caption: s.caption
        }))
      });
      toast.success(`Saved presentation "${deckTitle.trim()}".`);
      const res = await api.projects.listPresentations(projectId);
      setSavedDecks(res.presentations || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingDeck(false);
    }
  };

  const handleLoadDeck = (deck, launch = true) => {
    const keys = new Set(
      (deck.selected_items || []).map((i) =>
        i.kind === 'suggestion_image' ? `suggestion:${i.id}` : `file:${i.id}`
      )
    );
    setSelectedKeys(keys);
    setDeckTitle(deck.title);
    if (launch && keys.size > 0) {
      setActiveIndex(0);
      setPlayingSlideshow(true);
    }
  };

  const handleDeleteDeck = async (presId) => {
    try {
      await api.projects.deletePresentation(projectId, presId);
      toast.success('Presentation deck removed.');
      setSavedDecks((prev) => prev.filter((d) => d.id !== presId));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await stageRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser denied fullscreen; keep clean full-viewport modal fallback
    }
  };

  const exitPresentation = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setAutoAdvance(false);
    if (playingSlideshow) {
      setPlayingSlideshow(false);
    } else {
      onClose();
    }
  };

  // === FULL-SCREEN CLIENT SHOWCASE SLIDESHOW ===
  if (playingSlideshow) {
    const currentSlide = activeDeckSlides[activeIndex] || activeDeckSlides[0];
    const progressPct =
      activeDeckSlides.length > 0
        ? Math.round(((activeIndex + 1) / activeDeckSlides.length) * 100)
        : 0;

    return (
      <div
        ref={stageRef}
        className="lightbox-backdrop no-print"
        style={{ background: '#070707', zIndex: 1090 }}
      >
        {/* Minimal Luxury Client Header (Zero financial/internal ERP exposure) */}
        <div
          className="d-flex flex-wrap align-items-center justify-content-between px-4 py-3 border-bottom gap-2"
          style={{ borderColor: 'rgba(201,164,92,0.28)', background: 'rgba(11,11,11,0.94)' }}
        >
          <div>
            <div className="text-gold small fw-semibold text-uppercase">
              {project?.firm_name || 'Architecture Studio'} · Client Presentation
            </div>
            <div className="fw-semibold text-white">
              {project?.name} <span className="text-soft fw-normal">· {project?.client_name}</span>
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            <select
              className="form-select form-select-sm"
              style={{ width: 92 }}
              value={intervalSec}
              onChange={(e) => setIntervalSec(Number(e.target.value))}
              aria-label="Slideshow interval"
            >
              <option value={3}>3 sec</option>
              <option value={5}>5 sec</option>
              <option value={8}>8 sec</option>
            </select>
            <button
              type="button"
              className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                autoAdvance ? 'btn-gold' : 'btn-graphite'
              }`}
              onClick={() => setAutoAdvance((v) => !v)}
            >
              {autoAdvance ? <Pause size={14} /> : <Play size={14} />}
              <span>{autoAdvance ? 'Pause' : 'Auto Play'}</span>
            </button>
            <button
              type="button"
              className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
              onClick={toggleFullscreen}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span className="d-none d-sm-inline">{isFullscreen ? 'Window' : 'Full Screen'}</span>
            </button>
            <button
              type="button"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
              onClick={exitPresentation}
            >
              <X size={14} /> Exit Presentation
            </button>
          </div>
        </div>

        {/* Gold Progress Line */}
        <div className="w-100" style={{ height: 3, background: 'rgba(216,184,117,0.14)' }}>
          <div
            style={{
              width: `${progressPct}%`,
              height: '100%',
              background: '#D8B875',
              transition: 'width 300ms ease'
            }}
          />
        </div>

        {/* Large Photograph Stage */}
        <div className="flex-grow-1 position-relative d-flex flex-column align-items-center justify-content-center p-3 p-md-5 overflow-hidden">
          {activeDeckSlides.length > 1 && (
            <button
              type="button"
              className="btn btn-graphite position-absolute start-0 ms-3 top-50 translate-middle-y rounded-circle p-3"
              style={{ zIndex: 5 }}
              onClick={() =>
                setActiveIndex((idx) =>
                  idx <= 0 ? activeDeckSlides.length - 1 : idx - 1
                )
              }
              aria-label="Previous slide"
            >
              <ChevronLeft size={22} />
            </button>
          )}

          {currentSlide && (
            <div className="text-center d-flex flex-column align-items-center gap-3 w-100">
              <AuthImage
                key={currentSlide.slide_key}
                src={resolveApiUrl(currentSlide.content_url)}
                alt={currentSlide.title}
                style={{
                  maxWidth: '90vw',
                  maxHeight: '68vh',
                  objectFit: 'contain',
                  borderRadius: 14,
                  border: '1px solid rgba(201, 164, 92, 0.55)',
                  boxShadow: '0 24px 80px rgba(0,0,0,0.85)',
                  transition: 'opacity 250ms ease'
                }}
              />
              <div className="d-flex flex-wrap align-items-center justify-content-center gap-2">
                <span
                  className="px-3 py-1 rounded-pill small fw-semibold"
                  style={{
                    background: 'rgba(216,184,117,0.14)',
                    border: '1px solid rgba(201,164,92,0.45)',
                    color: '#d8b875'
                  }}
                >
                  {currentSlide.category}
                </span>
                <span className="fw-semibold text-white">{currentSlide.title}</span>
                <span className="text-muted-custom small tabular-nums">
                  ({activeIndex + 1} / {activeDeckSlides.length})
                </span>
              </div>
              {currentSlide.caption && (
                <div className="text-soft small" style={{ maxWidth: 680 }}>
                  {currentSlide.caption}
                </div>
              )}
            </div>
          )}

          {activeDeckSlides.length > 1 && (
            <button
              type="button"
              className="btn btn-graphite position-absolute end-0 me-3 top-50 translate-middle-y rounded-circle p-3"
              style={{ zIndex: 5 }}
              onClick={() =>
                setActiveIndex((idx) => (idx + 1) % activeDeckSlides.length)
              }
              aria-label="Next slide"
            >
              <ChevronRight size={22} />
            </button>
          )}
        </div>

        {/* Thumbnail Rail */}
        {activeDeckSlides.length > 1 && (
          <div
            className="px-4 py-2 border-top d-flex align-items-center justify-content-center gap-2 overflow-auto"
            style={{ borderColor: 'rgba(201,164,92,0.22)', background: '#111111' }}
          >
            {activeDeckSlides.map((s, idx) => (
              <button
                key={s.slide_key}
                type="button"
                className="p-0 rounded-2 overflow-hidden flex-shrink-0"
                style={{
                  width: 68,
                  height: 46,
                  border:
                    idx === activeIndex
                      ? '2px solid #D8B875'
                      : '1px solid rgba(140,107,61,0.35)',
                  opacity: idx === activeIndex ? 1 : 0.58,
                  background: '#090909'
                }}
                onClick={() => setActiveIndex(idx)}
              >
                <AuthImage
                  src={resolveApiUrl(s.content_url)}
                  alt={s.title}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // === SLIDE CURATION & DECK SELECTION VIEW ===
  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div
        className="lux-modal-dialog lux-modal-xl"
        style={{ maxWidth: 1080 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <Presentation size={18} className="text-gold" />
            <div>
              <h6 className="mb-0 fw-semibold">Client Presentation Mode — {project?.name}</h6>
              <div className="text-muted-custom" style={{ fontSize: 11 }}>
                Curate slides for {project?.client_name}. Financial figures, internal notes &amp; ERP controls remain hidden.
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm p-1 text-soft border-0" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="lux-modal-body d-flex flex-column gap-3" style={{ maxHeight: '75vh', overflowY: 'auto' }}>
          {loading ? (
            <div className="py-5 text-center text-soft">Loading project presentation assets...</div>
          ) : (
            <>
              {/* Saved Presentation Decks */}
              {savedDecks.length > 0 && (
                <div className="lux-surface p-3">
                  <div className="small text-gold fw-semibold text-uppercase mb-2">
                    Saved Client Showcases ({savedDecks.length})
                  </div>
                  <div className="d-flex flex-wrap gap-2">
                    {savedDecks.map((d) => (
                      <div
                        key={d.id}
                        className="lux-card px-3 py-2 d-inline-flex align-items-center gap-2"
                      >
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-white text-decoration-none fw-medium"
                          onClick={() => handleLoadDeck(d, true)}
                        >
                          <Play size={12} className="text-gold me-1" />
                          {d.title} ({d.selected_items?.length || 0})
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-muted-custom"
                          onClick={() => handleDeleteDeck(d.id)}
                          title="Delete saved deck"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Category Filter & Select Controls */}
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                <div className="d-flex flex-wrap gap-1">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`btn btn-sm ${
                        categoryFilter === cat ? 'btn-gold' : 'btn-graphite'
                      }`}
                      onClick={() => setCategoryFilter(cat)}
                    >
                      {cat === 'ALL' ? `All (${allSlides.length})` : cat}
                    </button>
                  ))}
                </div>

                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-graphite btn-sm"
                    onClick={() =>
                      setSelectedKeys(new Set(visiblePool.map((s) => s.slide_key)))
                    }
                  >
                    Select Visible
                  </button>
                  <button
                    type="button"
                    className="btn btn-graphite btn-sm"
                    onClick={() => setSelectedKeys(new Set())}
                  >
                    Clear All
                  </button>
                </div>
              </div>

              {allSlides.length === 0 ? (
                <div className="py-5 text-center text-soft">
                  No images in this project yet. Upload renderings, interior photos, or design suggestions first.
                </div>
              ) : (
                <div className="row g-3">
                  {visiblePool.map((slide) => {
                    const checked = selectedKeys.has(slide.slide_key);
                    return (
                      <div key={slide.slide_key} className="col-6 col-sm-4 col-md-3">
                        <div
                          className="lux-surface p-2 h-100 d-flex flex-column gap-2"
                          style={{
                            cursor: 'pointer',
                            borderColor: checked ? '#D8B875' : undefined,
                            background: checked ? 'rgba(216,184,117,0.08)' : undefined
                          }}
                          onClick={() => toggleSlide(slide.slide_key)}
                        >
                          <div className="gold-frame-thumb position-relative">
                            <AuthImage src={resolveApiUrl(slide.content_url)} alt={slide.title} loading="lazy" />
                            <span
                              className="position-absolute top-0 end-0 m-2 rounded-1 p-1 d-inline-flex"
                              style={{ background: 'rgba(9,9,9,0.85)', color: '#D8B875' }}
                            >
                              {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                            </span>
                          </div>
                          <div className="small fw-semibold text-white text-truncate">
                            {slide.title}
                          </div>
                          <div className="text-gold text-truncate" style={{ fontSize: 11 }}>
                            {slide.category}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="lux-modal-footer flex-wrap justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2 flex-grow-1" style={{ maxWidth: 420 }}>
            <input
              type="text"
              className="form-control form-control-sm"
              value={deckTitle}
              onChange={(e) => setDeckTitle(e.target.value)}
              placeholder="Presentation title to save..."
            />
            <button
              type="button"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1 flex-shrink-0"
              onClick={handleSaveDeck}
              disabled={savingDeck || activeDeckSlides.length === 0}
            >
              {savingDeck ? <ButtonSpinner size={12} /> : <Save size={13} />}
              <span>Save Deck</span>
            </button>
          </div>

          <div className="d-flex align-items-center gap-2">
            <span className="small text-soft me-1">
              {activeDeckSlides.length} slide(s) selected
            </span>
            <button type="button" className="btn btn-graphite" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              disabled={activeDeckSlides.length === 0}
              onClick={() => {
                setActiveIndex(0);
                setPlayingSlideshow(true);
              }}
            >
              <Play size={15} /> Launch Slideshow ({activeDeckSlides.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
