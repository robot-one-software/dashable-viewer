import { create } from 'zustand';

// Runtime state for horizontal dashboard pages (springboard snapping).
// Ephemeral — never persisted. The canvases configure pageCount from the
// dashboard config; go-to-page widget actions drive currentPage; the canvases
// translate the widget strip accordingly.

interface DashboardPagesState {
  /** 0-based index of the visible page. */
  currentPage: number;
  pageCount: number;
  /** Called by canvases whenever the dashboard (or its pageCount) changes. */
  configure: (pageCount: number) => void;
  /** 1-based page number, or relative 'next'/'prev' (both clamp at the ends). */
  goToPage: (target: number | 'next' | 'prev') => void;
  reset: () => void;
}

const clamp = (page: number, count: number) => Math.min(Math.max(0, page), Math.max(0, count - 1));

export const useDashboardPagesStore = create<DashboardPagesState>((set, get) => ({
  currentPage: 0,
  pageCount: 1,
  configure: (pageCount) => {
    const count = Math.max(1, Math.round(pageCount) || 1);
    set(state => ({ pageCount: count, currentPage: clamp(state.currentPage, count) }));
  },
  goToPage: (target) => {
    const { currentPage, pageCount } = get();
    const next = target === 'next' ? currentPage + 1
      : target === 'prev' ? currentPage - 1
        : (Number(target) || 1) - 1;
    set({ currentPage: clamp(next, pageCount) });
  },
  reset: () => set({ currentPage: 0, pageCount: 1 }),
}));

/** Imperative helper for widget click handlers (no hook subscription needed). */
export const goToDashboardPage = (target: number | 'next' | 'prev') =>
  useDashboardPagesStore.getState().goToPage(target);
