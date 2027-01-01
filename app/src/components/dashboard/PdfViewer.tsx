import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, RotateCcw, RotateCw, X, Columns, AlignVerticalJustifyCenter, AlignHorizontalJustifyCenter } from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

// Bundle the worker locally instead of relying on CDN.
// Vite will handle this via the ?url import and static copy.
// In production Tauri builds, the worker is copied to assets/ by vite-plugin-static-copy.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).href;

interface PdfViewerProps {
  url: string;
  fileName: string;
  onClose: () => void;
}

type ZoomMode = 'custom' | 'fit-width' | 'fit-page';

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.0;
const SCALE_STEP = 0.1;
const ROTATION_STEP = 90;

const PdfViewer: React.FC<PdfViewerProps> = ({ url, fileName, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<pdfjs.RenderTask | null>(null);

  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1.0);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-width');

  // --- Fit-width / fit-page calculation ---
  const computeFitScale = useCallback(
    (page: PDFPageProxy, mode: ZoomMode): number => {
      if (mode === 'custom' || !containerRef.current) return scale;
      const viewport = page.getViewport({ scale: 1.0, rotation });
      const container = containerRef.current;
      // Account for padding/scrollbar
      const availableWidth = container.clientWidth - 40;
      const availableHeight = container.clientHeight - 40;

      if (mode === 'fit-width') {
        return availableWidth / viewport.width;
      }
      // fit-page: fit both dimensions
      return Math.min(
        availableWidth / viewport.width,
        availableHeight / viewport.height
      );
    },
    [rotation, scale]
  );

  // --- Navigation ---
  const nextPage = useCallback(() => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  }, [totalPages]);

  const previousPage = useCallback(() => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  }, []);

  // --- Zoom ---
  const zoomIn = useCallback(() => {
    setZoomMode('custom');
    setScale((prev) => Math.min(MAX_SCALE, +(prev + SCALE_STEP).toFixed(1)));
  }, []);

  const zoomOut = useCallback(() => {
    setZoomMode('custom');
    setScale((prev) => Math.max(MIN_SCALE, +(prev - SCALE_STEP).toFixed(1)));
  }, []);

  const setFitWidth = useCallback(() => setZoomMode('fit-width'), []);
  const setFitPage = useCallback(() => setZoomMode('fit-page'), []);

  // --- Rotation ---
  const rotateLeft = useCallback(() => {
    setRotation((prev) => (prev - ROTATION_STEP + 360) % 360);
  }, []);

  const rotateRight = useCallback(() => {
    setRotation((prev) => (prev + ROTATION_STEP) % 360);
  }, []);

  // --- Download ---
  const downloadPdf = useCallback(async () => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('Download failed:', err);
    }
  }, [url, fileName]);

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target && (e.target as HTMLElement).tagName === 'INPUT') return;

      switch (e.key.toLowerCase()) {
        case 'escape':
          e.preventDefault();
          onClose();
          break;
        case 'arrowleft':
        case 'a':
          e.preventDefault();
          previousPage();
          break;
        case 'arrowright':
        case 'd':
          e.preventDefault();
          nextPage();
          break;
        case ' ':
          e.preventDefault();
          if (e.shiftKey) previousPage();
          else nextPage();
          break;
        case '+':
        case '=':
          e.preventDefault();
          zoomIn();
          break;
        case '-':
          e.preventDefault();
          zoomOut();
          break;
        case 'r':
          e.preventDefault();
          rotateRight();
          break;
        case 't':
          e.preventDefault();
          setShowThumbnails((prev) => !prev);
          break;
        case 'w':
          e.preventDefault();
          setFitWidth();
          break;
        case 'p':
          e.preventDefault();
          setFitPage();
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, previousPage, nextPage, zoomIn, zoomOut, rotateRight, setFitWidth, setFitPage]);

  // --- Ctrl/Cmd + Scroll zoom ---
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY < 0) zoomIn();
        else zoomOut();
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [zoomIn, zoomOut]);

  // --- Load PDF document ---
  useEffect(() => {
    let mounted = true;
    let pdfDoc: PDFDocumentProxy | null = null;

    const loadPdf = async () => {
      try {
        setLoading(true);
        setError(null);

        const loadingTask = pdfjs.getDocument({
          url,
          withCredentials: false,
          useSystemFonts: true,
          disableFontFace: false,
          verbosity: 0,
        });

        pdfDoc = await loadingTask.promise;

        if (!mounted) {
          pdfDoc.destroy();
          return;
        }

        setPdf(pdfDoc);
        setTotalPages(pdfDoc.numPages);
        setCurrentPage(1);

        // Generate thumbnails
        await generateThumbnails(pdfDoc);
      } catch (err) {
        console.error('PDF loading error:', err);
        if (mounted) {
          const message = err instanceof Error ? err.message : 'Failed to load PDF';
          // Provide user-friendly error for common corruption scenarios
          if (message.includes('Invalid PDF') || message.includes('Missing PDF')) {
            setError('This PDF file appears to be corrupted or invalid. Try downloading it and opening with a desktop PDF reader.');
          } else if (message.includes('password')) {
            setError('This PDF is password-protected. Password-protected PDFs are not supported yet.');
          } else {
            setError(message);
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadPdf();

    // Cleanup: destroy the PDFDocumentProxy to free memory
    return () => {
      mounted = false;
      if (pdfDoc) {
        pdfDoc.destroy();
      }
      setThumbnails([]);
    };
  }, [url]);

  // --- Generate thumbnails ---
  const generateThumbnails = async (pdfDoc: PDFDocumentProxy) => {
    const results: string[] = [];
    // Limit thumbnail generation to prevent memory issues on huge PDFs
    const maxThumbnails = Math.min(pdfDoc.numPages, 100);

    for (let i = 1; i <= maxThumbnails; i++) {
      try {
        const page = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale: 0.2 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        await page.render({ canvasContext: ctx, viewport }).promise;
        results.push(canvas.toDataURL('image/jpeg', 0.5));
      } catch {
        // Skip failed thumbnails
        results.push('');
      }
    }

    setThumbnails(results);
  };

  // --- Render current page ---
  useEffect(() => {
    if (!pdf || !canvasRef.current) return;

    let cancelled = false;

    const renderPage = async () => {
      try {
        // Cancel any previous in-flight render
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const page = await pdf.getPage(currentPage);

        // Compute scale for fit modes
        let activeScale = scale;
        if (zoomMode !== 'custom') {
          activeScale = computeFitScale(page, zoomMode);
          // Update the displayed scale without triggering zoomMode reset
          if (!cancelled) setScale(activeScale);
        }

        const viewport = page.getViewport({ scale: activeScale, rotation });
        const canvas = canvasRef.current!;
        const context = canvas.getContext('2d')!;

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        const task = page.render({ canvasContext: context, viewport });
        renderTaskRef.current = task;

        await task.promise;
      } catch (err: unknown) {
        // Cancelled renders are expected, not errors
        if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'RenderingCancelledException') return;
        if (!cancelled) {
          console.error('Page rendering error:', err);
          setError('Failed to render page');
        }
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdf, currentPage, scale, rotation, zoomMode, computeFitScale]);

  // --- Loading state ---
  if (loading) {
    return (
      <div className="fixed inset-0 bg-[#141416] flex items-center justify-center z-[150]">
        <div className="text-zinc-200 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-telegram-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-zinc-400">Loading PDF…</p>
        </div>
      </div>
    );
  }

  // --- Error state with corrupted PDF fallback ---
  if (error) {
    return (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[150] p-4">
        <div className="bg-telegram-surface border border-telegram-border rounded-xl p-5 max-w-sm w-full shadow-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-telegram-danger">PDF Loading Error</h2>
            <button onClick={onClose} aria-label="Close PDF viewer" className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover">
              <X size={16} />
            </button>
          </div>
          <p className="text-xs text-telegram-subtext">{error}</p>
          <div className="flex gap-2">
            <button
              onClick={downloadPdf}
              className="btn-primary h-8 px-3 rounded-md text-xs font-medium flex items-center gap-1.5"
            >
              <Download size={14} /> Download Instead
            </button>
            <button
              onClick={onClose}
              className="h-8 px-3 rounded-md bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-xs font-medium text-telegram-text"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-[#141416] z-[150] flex flex-col">
      {/* Header toolbar */}
      <div className="h-12 bg-[#1B1B1E] border-b border-[#2C2C32] text-[#F4F4F6] px-3.5 flex items-center justify-between gap-2 z-10 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-sm font-semibold truncate max-w-[260px] sm:max-w-md">{fileName}</h2>
          <span className="text-[11px] font-mono text-[#A1A1AA] shrink-0">
            {currentPage} / {totalPages}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Zoom controls */}
          <button onClick={zoomOut} disabled={scale <= MIN_SCALE} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md disabled:opacity-40" title="Zoom Out (-)" aria-label="Zoom out">
            <ZoomOut size={16} />
          </button>
          <span className="text-xs font-mono min-w-[46px] text-center text-[#A1A1AA]">{Math.round(scale * 100)}%</span>
          <button onClick={zoomIn} disabled={scale >= MAX_SCALE} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md disabled:opacity-40" title="Zoom In (+)" aria-label="Zoom in">
            <ZoomIn size={16} />
          </button>

          <div className="w-px h-5 bg-[#2C2C32] mx-1" />

          {/* Fit modes */}
          <button
            onClick={setFitWidth}
            className={`w-8 h-8 flex items-center justify-center rounded-md ${zoomMode === 'fit-width' ? 'bg-[#3B82F6]/20 text-[#3B82F6]' : 'hover:bg-[#2F2F36]'}`}
            title="Fit Width (W)"
            aria-label="Fit width"
          >
            <AlignVerticalJustifyCenter size={16} />
          </button>
          <button
            onClick={setFitPage}
            className={`w-8 h-8 flex items-center justify-center rounded-md ${zoomMode === 'fit-page' ? 'bg-[#3B82F6]/20 text-[#3B82F6]' : 'hover:bg-[#2F2F36]'}`}
            title="Fit Page (P)"
            aria-label="Fit page"
          >
            <AlignHorizontalJustifyCenter size={16} />
          </button>

          <div className="w-px h-5 bg-[#2C2C32] mx-1" />

          {/* Rotation */}
          <button onClick={rotateLeft} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md" title="Rotate Left" aria-label="Rotate left">
            <RotateCcw size={16} />
          </button>
          <button onClick={rotateRight} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md" title="Rotate Right (R)" aria-label="Rotate right">
            <RotateCw size={16} />
          </button>

          <div className="w-px h-5 bg-[#2C2C32] mx-1" />

          {/* Navigation */}
          <button onClick={previousPage} disabled={currentPage <= 1} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md disabled:opacity-40" title="Previous Page (← or A)" aria-label="Previous page">
            <ChevronLeft size={16} />
          </button>
          <button onClick={nextPage} disabled={currentPage >= totalPages} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md disabled:opacity-40" title="Next Page (→ or D)" aria-label="Next page">
            <ChevronRight size={16} />
          </button>

          <div className="w-px h-5 bg-[#2C2C32] mx-1" />

          {/* Utility */}
          <button
            onClick={() => setShowThumbnails(!showThumbnails)}
            className={`w-8 h-8 flex items-center justify-center rounded-md ${showThumbnails ? 'bg-[#3B82F6]/20 text-[#3B82F6]' : 'hover:bg-[#2F2F36]'}`}
            title="Toggle Thumbnails (T)"
            aria-label="Toggle thumbnails"
          >
            <Columns size={16} />
          </button>
          <button onClick={downloadPdf} className="w-8 h-8 flex items-center justify-center hover:bg-[#2F2F36] rounded-md" title="Download PDF" aria-label="Download PDF">
            <Download size={16} />
          </button>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center hover:bg-[#EF4444] rounded-md" title="Close (ESC)" aria-label="Close PDF viewer">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main viewer area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Thumbnail sidebar */}
        {showThumbnails && (
          <div className="w-40 bg-[#1B1B1E] border-r border-[#2C2C32] overflow-y-auto p-2.5 space-y-2 shrink-0">
            {thumbnails.map((thumbnail, index) => (
              <button
                key={index + 1}
                onClick={() => setCurrentPage(index + 1)}
                className={`w-full p-1 rounded-md hover:bg-[#2F2F36] transition-colors ${
                  currentPage === index + 1 ? 'bg-[#27272C] ring-2 ring-[#3B82F6]' : ''
                }`}
              >
                {thumbnail ? (
                  <img src={thumbnail} alt={`Page ${index + 1}`} className="w-full h-auto rounded-sm" />
                ) : (
                  <div className="w-full aspect-[3/4] bg-[#27272C] rounded-sm flex items-center justify-center text-[#A1A1AA] text-xs font-mono">
                    {index + 1}
                  </div>
                )}
                <div className="text-[11px] font-mono text-center text-[#A1A1AA] mt-1">{index + 1}</div>
              </button>
            ))}
          </div>
        )}

        {/* PDF canvas container */}
        <div
          ref={containerRef}
          className="flex-1 overflow-auto bg-[#141416] flex items-start justify-center p-5"
        >
          <canvas
            ref={canvasRef}
            className="shadow-2xl rounded-sm"
            style={{ maxWidth: '100%' }}
          />
        </div>
      </div>

      {/* Footer page navigation */}
      <div className="h-10 bg-[#1B1B1E] border-t border-[#2C2C32] text-[#F4F4F6] px-4 flex items-center justify-center gap-3 shrink-0">
        <button
          onClick={previousPage}
          disabled={currentPage <= 1}
          className="h-7 px-3 bg-[#27272C] border border-[#2C2C32] rounded-md hover:bg-[#2F2F36] disabled:opacity-40 disabled:cursor-not-allowed text-xs"
        >
          Previous
        </button>

        <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
          <span>Page</span>
          <input
            type="number"
            value={currentPage}
            onChange={(e) => {
              const page = parseInt(e.target.value, 10);
              if (page >= 1 && page <= totalPages) setCurrentPage(page);
            }}
            className="w-12 h-7 px-1.5 bg-[#27272C] border border-[#2C2C32] text-[#F4F4F6] font-mono rounded-md text-center text-xs focus:outline-none focus:border-[#3B82F6]"
            min="1"
            max={totalPages}
          />
          <span>of {totalPages}</span>
        </div>

        <button
          onClick={nextPage}
          disabled={currentPage >= totalPages}
          className="h-7 px-3 bg-[#27272C] border border-[#2C2C32] rounded-md hover:bg-[#2F2F36] disabled:opacity-40 disabled:cursor-not-allowed text-xs"
        >
          Next
        </button>
      </div>
    </div>
  );
};

export default PdfViewer;