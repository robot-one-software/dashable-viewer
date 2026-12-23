

'use client';

import { isContainerWidgetType } from '@/lib/containerTypes';
import { remapCollectionRefs } from '@/lib/collection';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { nanoid } from 'nanoid';
import { stripOwnEntities, findConditionOverrides, patchConditionOverrides, seedPositionOverride } from '@/lib/conditions';
import { splitStatePatch } from '@/lib/conditionState';
import { commitFocusedField } from '@/lib/commitFocusedField';
import { WIDGET_TEMPLATES } from '@/components/dashboard/widget-properties/properties-constants';
import type { DashboardConfig, WidgetConfig, SavedWidgetConfig, ConditionalNavigationConfig, ConditionalVisibilityConfig, RefreshConfig, ConditionConfig, ConditionOverrides, TransformConfig, CollectionConfig } from '@/types/dashboard';
import { db } from '@/lib/firebase';
import { doc, setDoc, collection, serverTimestamp, getDoc } from 'firebase/firestore';
import { toast } from "@/hooks/use-toast";
import { debounce } from '@/lib/utils';
import { remapEntities } from '@/lib/entityRemap';
import { scaleGroupChildren, type GroupResizeBaseline } from '@/lib/scaleGroup';
import { useConnectivityStore } from '@/stores/connectivityStore';

const USERS_COLLECTION_NAME = 'users';
const DASHBOARDS_SUBCOLLECTION_NAME = 'dashboards';

// Undo/redo tuning.
// Pending auto-hide timers for toggleWidgetVisibility actions (module-level so
// they survive widget re-renders; keyed by target widget id).
const actionVisibilityTimers = new Map<string, ReturnType<typeof setTimeout>>();

const HISTORY_LIMIT = 100;
const HISTORY_COALESCE_MS = 700;
const HISTORY_NOW = () => Date.now();

// New helper function to recursively get all widgets in a group
const getAllWidgetsInGroupRecursive = (
  startWidgetId: string,
  allWidgetsMap: Map<string, WidgetConfig>,
  collectedIds: Set<string>
) => {
  if (collectedIds.has(startWidgetId)) return;
  collectedIds.add(startWidgetId);

  const widget = allWidgetsMap.get(startWidgetId);
  if (widget && isContainerWidgetType(widget.type)) {
    if (widget.childWidgetIds) {
      widget.childWidgetIds.forEach(childId => {
        getAllWidgetsInGroupRecursive(childId, allWidgetsMap, collectedIds);
      });
    }
    if (widget.flipBackChildWidgetIds) {
      widget.flipBackChildWidgetIds.forEach(childId => {
        getAllWidgetsInGroupRecursive(childId, allWidgetsMap, collectedIds);
      });
    }
    // Support for Multi-View (Flip Widget)
    if (widget.views) {
      widget.views.forEach(view => {
        if (view.childWidgetIds) {
          view.childWidgetIds.forEach(childId => {
            getAllWidgetsInGroupRecursive(childId, allWidgetsMap, collectedIds);
          });
        }
      });
    }
  }
};


// Define the structure of the store
interface DashboardState {
  dashboardConfig: DashboardConfig | null;
  selectedWidgetIds: string[];
  isSaving: boolean;
  isLoadingInitial: boolean;
  lastDeletedWidgets: WidgetConfig[];
  // Undo/redo stacks hold snapshots of the widgets array (immutable updates
  // everywhere mean a shallow array copy is a safe snapshot).
  _undoStack: WidgetConfig[][];
  _redoStack: WidgetConfig[][];
  _lastSnapshotKey: string | null;
  _lastSnapshotAt: number;
  sessionId: string | null;
  dimensionCaptureRequest: {
    requestId: string;
  } | null;
  isEditing: boolean;
  isAppFullScreenMode: boolean;
  editingGroupId: string | null;
  editingGroupType: string | null; // widget type of the container being edited (e.g. 'flip-widget'), captured on enter while the real config is still present
  editingGroupViewTitles: string[] | null; // flip container's view titles (for "flip to specific view" pickers inside the editor)
  /** The collection whose template is open in the group editor. The editor
   * runs on a mock config without the container, so the entity sync reads
   * the source from here to keep `collection:<id>:record` published. */
  editingCollection: { widgetId: string; haConnectionId?: string; config: CollectionConfig } | null;
  /** Which record the template's "Current record" entity mirrors while editing. */
  collectionPreviewIndex: number;
  setCollectionPreviewIndex: (index: number) => void;
  /** Client-only: the record each collection shows right now in live mode
   * (rotate / slide / grid), so its "Current record" entity can follow and a
   * widget outside the container can show "3 of 7" or the live headline. */
  collectionLiveIndex: Map<string, number>;
  setCollectionLiveIndex: (widgetId: string, index: number) => void;
  /** Nested editing (e.g. a group inside a flip widget's editor): each entry
   * snapshots the CONTAINER editor's mock config + context so saving/cancelling
   * the inner editor returns to the container instead of falling out to a
   * mock-as-dashboard state (which lost work). */
  nestedEditorStack: Array<{
    containerId: string;
    containerType: string | null;
    viewTitles: string[] | null;
    activeIndex: number;
    mockConfig: DashboardConfig;
  }>;
  editingFlipSide: 'front' | 'back'; // New state for Flip Widget editing
  editingViewIndex?: number; // New state for Multi-View editing (0-indexed)
  hiddenWidgetIds: Set<string>; // New state to control visibility in the editor
  conditionalVisibilityOverrides: Map<string, { hidden: boolean; opacity: number }>; // Client-only, computed by ConditionalVisibilityManager
  actionVisibilityOverrides: Map<string, boolean>; // Client-only, widgetId → hidden, driven by toggleWidgetVisibility actions
  flipCommands: Map<string, { nonce: number; backSeconds?: number; targetView?: number | 'next' | 'prev'; at: number }>; // Client-only, widgetId → external flip trigger (at = ms timestamp, used to swallow the same click's bubble)
  countdownCommands: Map<string, { nonce: number; seconds: number; at: number }>; // Client-only, widgetId → startCountdown trigger (counts down `seconds` from `at`)
  kioskUnlockedUntil: number | null; // Client-only, ms epoch — kiosk lock controls disabled until then
  widgetStartHidden: Map<string, boolean>; // Client-only, widgetId → startHidden default (registered by WidgetRenderer; the panel doesn't populate store dashboardConfig)

  // New state properties for userId and dashboardId
  currentUserId: string | null;
  currentDashboardId: string | null;

  // Actions to manipulate the store
  setDashboardConfig: (config: DashboardConfig | null) => void;
  setIsLoadingInitial: (isLoading: boolean) => void;
  setSelectedWidgetIds: (ids: string[]) => void;
  toggleWidgetSelection: (id: string) => void;
  clearWidgetSelection: () => void;
  updateWidget: (widgetId: string, updates: Partial<WidgetConfig>) => void;
  updateWidgetClientOnly: (widgetId: string, updates: Partial<WidgetConfig>) => void;
  updateMultipleWidgetsPosition: (widgets: { id: string; x: number; y: number }[]) => void;
  addWidget: (widgetTemplate: Omit<WidgetConfig, 'id'>, groupId?: string | null) => WidgetConfig | null;
  addWidgets: (widgets: Omit<WidgetConfig, 'id'>[], position: { x: number; y: number }, groupId?: string | null) => void;
  removeWidget: (widgetId: string) => void;
  removeWidgets: (widgetIds: string[]) => void;
  duplicateWidget: (widgetId: string) => WidgetConfig | null;
  groupWidgets: (widgetIds: string[], parentGroupId?: string | null) => WidgetConfig | null;
  ungroupWidget: (groupId: string) => void;
  // New Batch Actions
  updateWidgets: (widgetIds: string[], updates: Partial<WidgetConfig>) => void;
  // Shared conditional styling: author one condition, applied as a copy to
  // every selected widget (each tagged with a common sharedGroupId).
  addSharedCondition: (widgetIds: string[], template: Partial<ConditionConfig>, useOwnEntity: boolean) => void;
  updateSharedCondition: (widgetIds: string[], sharedGroupId: string, updates: Partial<ConditionConfig>, useOwnEntity: boolean) => void;
  removeSharedCondition: (widgetIds: string[], sharedGroupId: string) => void;
  // Rewrite entity references (old id → new id) across the given widgets.
  remapEntitiesOnWidgets: (widgetIds: string[], mapping: Record<string, string>) => void;
  // Shared value transforms: append one transform (a copy per widget, tagged
  // with a common sharedGroupId) to every selected widget's transforms list.
  addSharedTransform: (widgetIds: string[], transform: TransformConfig) => void;
  removeSharedTransform: (widgetIds: string[], sharedGroupId: string) => void;
  alignWidgets: (widgetIds: string[], alignment: 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y') => void;
  distributeWidgets: (widgetIds: string[], axis: 'x' | 'y', spacing?: number) => void;
  resizeWidgets: (widgetIds: string[], type: 'match-width' | 'match-height', target?: 'max' | 'min' | number) => void;
  stackWidgets: (widgetIds: string[], direction: 'horizontal' | 'vertical') => void;
  updateDimensions: (width: number | null, height: number | null) => void;
  updateDashboardBackgroundColor: (color: string | null | undefined) => void;
  updateDashboardPageCount: (count: number) => void;
  updateEnableFloatingDotsEffect: (enabled: boolean) => void;
  updateBackgroundEffect: (effect: import('@/lib/backgroundEffects').BackgroundEffectConfig | null) => void;
  updateBackgroundEffectConditions: (rules: NonNullable<import('@/types/dashboard').DashboardConfig['backgroundEffectConditions']>) => void;
  updateSceneLighting: (config: import('@/lib/sceneLighting').SceneLightingConfig | null) => void;
  updateEnableModernGradientEffect: (enabled: boolean) => void;
  updateEnableAnimatedGradientEffect: (enabled: boolean) => void;
  updateTransitionDurationMs: (duration: number) => void;
  updateFloatingDotsAnimationSpeed1: (speed: number) => void;
  updateFloatingDotsAnimationSpeed2: (speed: number) => void;
  updateModernGradientSphere1Speed: (speed: number) => void;
  updateModernGradientSphere2Speed: (speed: number) => void;
  updateModernGradientSphere3Speed: (speed: number) => void;
  updateModernGradientGlowSpeed: (speed: number) => void;
  updateModernGradientSphere1HexColor1: (color: string) => void;
  updateModernGradientSphere1HexColor2: (color: string) => void;
  updateModernGradientSphere2HexColor1: (color: string) => void;
  updateModernGradientSphere2HexColor2: (color: string) => void;
  updateModernGradientSphere3HexColor1: (color: string) => void;
  updateModernGradientSphere3HexColor2: (color: string) => void;
  updateModernGradientGlowHexColor: (color: string) => void;
  updateAnimatedGradientSpeed: (speed: number) => void;
  updateAnimatedGradientColor1: (color: string) => void;
  updateAnimatedGradientColor2: (color: string) => void;
  updateAnimatedGradientColor3: (color: string) => void;
  updateAnimatedGradientColor4: (color: string) => void;
  updateConditionalNavConfig: (config: Partial<ConditionalNavigationConfig>) => void;
  updateKioskLockSettings: (settings: { kioskLockEscape?: boolean; kioskLockPanelToolbar?: boolean }) => void;
  updateMediaDevicePairs: (pairs: import('@/types/dashboard').MediaDevicePair[]) => void;
  updateConditionalVisibilityConfig: (config: Partial<ConditionalVisibilityConfig>) => void;
  setConditionalVisibilityOverrides: (overrides: Map<string, { hidden: boolean; opacity: number }>) => void;
  /** Action-driven show/hide of a widget by id (works in editor + panel). */
  applyVisibilityAction: (targetWidgetId: string, mode: 'toggle' | 'show' | 'hide', autoHideSeconds?: number) => void;
  /** Trigger a target Flip widget (next/prev/specific view), optionally flipping back after N seconds. */
  triggerFlipWidget: (targetWidgetId: string, flipBackSeconds?: number, targetView?: number | 'next' | 'prev') => void;
  triggerCountdownWidget: (targetWidgetId: string, seconds: number) => void;
  unlockKiosk: (minutes: number) => void;
  /** WidgetRenderer registers each widget's startHidden default (the panel viewer doesn't populate store dashboardConfig). */
  registerWidgetStartHidden: (widgetId: string, startHidden: boolean) => void;
  /** Client-only: the conditional-styling rule (and case) the panel is previewing, forced on while set. */
  conditionPreview: { widgetId: string; ruleId: string; caseId?: string } | null;
  setConditionPreview: (preview: { widgetId: string; ruleId: string; caseId?: string } | null) => void;
  /** Client-only: the rule (or case) whose position override the canvas is editing
   * ("Adjust on canvas"): drags and resizes of that widget write to it. Implies a preview of it. */
  conditionCanvasEdit: { widgetId: string; ruleId: string; caseId?: string } | null;
  /** Start (seeding the override's x, y, width and height from the widget so it does not jump) or stop canvas editing. */
  setConditionCanvasEdit: (target: { widgetId: string; ruleId: string; caseId?: string } | null) => void;
  /** Client-only: the rule (or case) the properties panel is editing in place. While set, the
   * panel shows the widget as it is in that state and `updateWidget` writes the settings a rule
   * can change to that rule instead of the widget. Implies a preview of it. */
  conditionEditState: { widgetId: string; ruleId: string; caseId?: string } | null;
  setConditionEditState: (target: { widgetId: string; ruleId: string; caseId?: string } | null) => void;
  /** Client-only: bumped when an edit made in a state went to the widget itself (a setting rules cannot change). */
  conditionEditSharedAt: number;
  /** Merge `patch` into one rule's (or case's) overrides on a widget. */
  updateConditionOverrides: (widgetId: string, ruleId: string, caseId: string | undefined, patch: Partial<ConditionOverrides>) => void;
  updateRefreshConfig: (config: Partial<RefreshConfig>) => void;
  resetDashboardSetup: () => void;
  resizeGroupAndChildren: (groupId: string, newWidth: number, newHeight: number, baseline?: GroupResizeBaseline) => void;
  /** Shrink/grow a group's frame to tightly wrap its children's visual
   * (rotation-aware) bounds, without scaling or moving the children. */
  fitGroupToChildren: (groupId: string) => void;
  enterEditMode: () => void;
  exitEditMode: () => void;
  enterGroupEditMode: (groupId: string) => void;
  /** Editor-only stage preview: members forced onto a stage while editing so
   * layouts can be checked without triggering real rules. Never persisted. */
  stagePreview: { stageId: string | null; memberIds: string[] };
  setStagePreview: (stageId: string | null, memberIds: string[]) => void;
  exitGroupEditMode: (saveChanges?: boolean) => void;
  setEditingFlipSide: (side: 'front' | 'back') => void; // New action
  setEditingViewIndex: (index: number) => void; // New action
  setSessionId: (sessionId: string | null) => void;
  requestDimensionCapture: () => void;
  setDimensionCaptureRequest: (dimensionCaptureRequest: { requestId: string; } | null) => void;
  undoLastDeletion: () => void;
  // Multi-level undo/redo of widget-layout changes.
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /**
   * Snapshot the current widgets array onto the undo stack. Discrete store
   * mutations call this internally; the editor page calls it once at the start
   * of a continuous gesture (drag, arrow-nudge, property edit). `coalesceKey`
   * merges rapid same-key snapshots into one undo step so a slider drag or a
   * burst of nudges collapses to a single undo.
   */
  pushUndoSnapshot: (coalesceKey?: string) => void;
  saveWidgetAsTemplate: (widgetId: string, templateName: string, existingTemplateId?: string) => Promise<void>;
  copyWidgetsToOtherDashboard: (targetDashboardId: string, widgetsToCopy: WidgetConfig[]) => Promise<boolean>;

  // New action
  setUserIdAndDashboardId: (userId: string | null, dashboardId: string | null) => void;
  reorderWidgets: (draggedId: string, targetId: string) => void;
  getAllWidgetsInGroup: (startWidgetId: string) => WidgetConfig[];
  toggleWidgetVisibility: (widgetId: string) => void; // New action for hiding widgets
  duplicateWidgets: (widgetIds: string[]) => void;

  // Internal trigger to save the dashboard.
  _triggerSave: () => void;
  _endCanvasEditUnlessSelected: () => void;
  flushSave: () => Promise<void>;
}

const _saveDashboardToFirestore = async (userId: string, dashboardId: string, config: DashboardConfig) => {
  if (!userId || !dashboardId) return;
  if (config.id === 'universal-editor-mock') {
    console.warn('[DashboardStore] Attempted to save mock config to Firestore. Aborting.');
    return;
  }
  // Safety: don't save if the config's own ID doesn't match the target dashboard
  if (config.id && config.id !== dashboardId) {
    console.warn(`[DashboardStore] Config ID "${config.id}" does not match target dashboard "${dashboardId}". Aborting save to prevent cross-contamination.`);
    return;
  }
  // Dedupe: an unchanged config never hits Firestore. Some effects re-trigger
  // saves when the snapshot echo replaces the config object; before updatedAt
  // stamping that was one harmless redundant write, but a stamped write always
  // changes the doc → new echo → infinite save loop. Value-compare breaks it.
  const payload = stableStringify(config);
  if (_lastSavedDashboardId === dashboardId && _lastSavedPayload === payload) {
    return;
  }
  useDashboardStore.setState({ isSaving: true });
  try {
    const docRef = doc(db, USERS_COLLECTION_NAME, userId, DASHBOARDS_SUBCOLLECTION_NAME, dashboardId);
    // Full overwrite (no merge) to ensure widgets array is replaced, not merged.
    // updatedAt drives the HA panel's auto-update check — without it the panel
    // can never tell a new version arrived.
    await setDoc(docRef, { ...config, updatedAt: serverTimestamp() });
    _lastSavedDashboardId = dashboardId;
    _lastSavedPayload = payload;
  } catch (error) {
    console.error(`[DashboardStore] Error saving dashboard "${dashboardId}" to Firestore:`, error);
  } finally {
    // A short delay before clearing the saving flag to make the UI feel less flickery
    setTimeout(() => useDashboardStore.setState({ isSaving: false }), 250);
  }
};

// Editor activity beacon: the sync layer defers applying incoming snapshots
// while the user is actively mutating, so a stale echo can never clobber a
// newer local edit (drag reverts / just-added widgets vanishing).
export const editActivity = { lastMutationAt: 0 };

// Last successfully written payload (per dashboard) for the save dedupe.
let _lastSavedDashboardId: string | null = null;
let _lastSavedPayload: string | null = null;

// Order-insensitive serialization for the dedupe: Firestore echoes return the
// same values with DIFFERENT key ordering, so plain JSON.stringify never
// matches the last-saved payload and echo-triggered re-saves loop forever
// (save → echo reorders keys → "changed" → save …). Sorting keys makes a
// value-identical echo serialize identically, starving the loop.
const stableStringify = (v: any): string => {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
    .map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
};

const debouncedSave = debounce((getFn: () => DashboardState) => {
  const { currentUserId, currentDashboardId, dashboardConfig, isEditing } = getFn();

  // Safety: Prevent auto-saves from View-Only clients (e.g., tablets).
  // This stops "auto-fix" or "migration" logic on stale clients from overwriting
  // the latest changes made by an editor.
  if (!isEditing) {
    // console.debug("[DashboardStore] Ignored save trigger because we are not in edit mode.");
    return;
  }

  if (currentUserId && currentDashboardId && dashboardConfig) {
    _saveDashboardToFirestore(currentUserId, currentDashboardId, dashboardConfig);
  }
}, 500); // 500ms debounce delay


// Create the store
export const useDashboardStore = create<DashboardState>()(
  persist(
    (set, get) => ({
      dashboardConfig: null,
      selectedWidgetIds: [],
      isSaving: false,
      isLoadingInitial: true,
      lastDeletedWidgets: [],
      _undoStack: [],
      _redoStack: [],
      _lastSnapshotKey: null,
      _lastSnapshotAt: 0,
      sessionId: null,
      dimensionCaptureRequest: null,
      isEditing: false,
      isAppFullScreenMode: false,
      editingGroupId: null,
      editingGroupType: null,
      editingGroupViewTitles: null,
      editingCollection: null,
      collectionPreviewIndex: 0,
      setCollectionPreviewIndex: (index) => set({ collectionPreviewIndex: Math.max(0, Math.floor(index)) }),
      collectionLiveIndex: new Map<string, number>(),
      setCollectionLiveIndex: (widgetId, index) => {
        const cur = get().collectionLiveIndex;
        if (cur.get(widgetId) === index) return;
        const next = new Map(cur);
        next.set(widgetId, index);
        set({ collectionLiveIndex: next });
      },
      nestedEditorStack: [],
      stagePreview: { stageId: null, memberIds: [] },
      setStagePreview: (stageId, memberIds) => set({ stagePreview: { stageId, memberIds } }),
      editingFlipSide: 'front',
      hiddenWidgetIds: new Set<string>(),
      conditionalVisibilityOverrides: new Map<string, { hidden: boolean; opacity: number }>(),
      actionVisibilityOverrides: new Map<string, boolean>(),
      conditionPreview: null,
      conditionCanvasEdit: null,
      conditionEditState: null,
      conditionEditSharedAt: 0,
      flipCommands: new Map<string, { nonce: number; backSeconds?: number; targetView?: number | 'next' | 'prev'; at: number }>(),
      countdownCommands: new Map<string, { nonce: number; seconds: number; at: number }>(),
      kioskUnlockedUntil: null,
      widgetStartHidden: new Map<string, boolean>(),
      currentUserId: null,
      currentDashboardId: null,

      setDashboardConfig: (config) => set({ dashboardConfig: config, isLoadingInitial: false }),
      setIsLoadingInitial: (isLoading) => set({ isLoadingInitial: isLoading }),
      // Each setter first commits a property field still being typed in, so
      // its value lands on the widget it was typed for (see commitFocusedField).
      setSelectedWidgetIds: (ids) => { commitFocusedField(); set({ selectedWidgetIds: ids }); get()._endCanvasEditUnlessSelected(); },
      toggleWidgetSelection: (id) => {
        commitFocusedField();
        set((state) => ({
          selectedWidgetIds: state.selectedWidgetIds.includes(id)
            ? state.selectedWidgetIds.filter((selectedId) => selectedId !== id)
            : [...state.selectedWidgetIds, id],
        }));
        get()._endCanvasEditUnlessSelected();
      },
      clearWidgetSelection: () => { commitFocusedField(); set({ selectedWidgetIds: [] }); get()._endCanvasEditUnlessSelected(); },
      // A canvas edit lives only while its widget is the single selected one.
      _endCanvasEditUnlessSelected: () => {
        const { conditionCanvasEdit: edit, conditionEditState: editState, selectedWidgetIds } = get();
        const only = selectedWidgetIds.length === 1 ? selectedWidgetIds[0] : null;
        if (edit && edit.widgetId !== only) set({ conditionCanvasEdit: null });
        // Editing a state in place ends with the selection, and its preview with it.
        if (editState && editState.widgetId !== only) get().setConditionEditState(null);
      },




      // ... (store implementation)

      // In create():
      // ...
      updateWidget: (widgetId, updates) => {
        // A state picked on the properties panel's state bar: the settings a rule
        // can change go to that rule (or case), everything else to the widget.
        const editState = get().conditionEditState;
        if (editState && editState.widgetId === widgetId) {
          const target = get().dashboardConfig?.widgets.find(w => w.id === widgetId);
          const current = target ? findConditionOverrides(target.conditionalStylingConfigs, editState.ruleId, editState.caseId) : null;
          if (target && current) {
            const { rule, base } = splitStatePatch(target.type, updates as Record<string, unknown>, current);
            if (Object.keys(rule).length > 0) get().updateConditionOverrides(widgetId, editState.ruleId, editState.caseId, rule);
            if (Object.keys(base).length === 0) return;
            updates = base as Partial<WidgetConfig>;
            if (Object.keys(base).some(k => !k.startsWith('conditionalStyling'))) set({ conditionEditSharedAt: Date.now() });
          }
        }
        // Coalesce rapid edits to one widget (slider drag, typing) into a
        // single undo step; a no-op when not in edit mode.
        get().pushUndoSnapshot(`update:${widgetId}`);
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              widgets: state.dashboardConfig.widgets.map((widget) =>
                widget.id === widgetId ? { ...widget, ...updates } : widget
              ) as WidgetConfig[], // Explicit cast to help TS
            }
            : null,
        }));
        get()._triggerSave();
      },
      // ...
      updateWidgetClientOnly: (widgetId, updates) =>
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              widgets: state.dashboardConfig.widgets.map((widget) =>
                widget.id === widgetId ? { ...widget, ...updates } : widget
              ) as WidgetConfig[],
            }
            : null,
        })),
      updateMultipleWidgetsPosition: (widgets) => {
        set((state) => {
          if (!state.dashboardConfig) return state;
          const updatedWidgetsMap = new Map(widgets.map(w => [w.id, w]));
          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: state.dashboardConfig.widgets.map((widget) => {
                const updatedPosition = updatedWidgetsMap.get(widget.id);
                return updatedPosition ? { ...widget, x: updatedPosition.x, y: updatedPosition.y } : widget;
              }),
            }
          };
        });
        get()._triggerSave();
      },
      addWidget: (widgetTemplate, groupId = null) => {
        let newWidget: WidgetConfig | null = null;
        set((state) => {
          if (!state.dashboardConfig) return state;

          const baseWidget = {
            id: nanoid(),
            ...widgetTemplate,
          };

          if (groupId) {
            newWidget = {
              type: 'unknown',
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              ...baseWidget,
              groupId: groupId || undefined
            };

            // Also add the new widget's ID to the parent group's childWidgetIds array
            const widgets = state.dashboardConfig.widgets.map(w => {
              if (w.id === groupId) {
                console.warn('[DashboardStore] FOUND PARENT GROUP:', groupId, 'Current childIds:', w.childWidgetIds?.length, 'Side:', state.editingFlipSide, 'ViewIndex:', state.editingViewIndex);

                // Handle Flip Widget with Multi-View (modern views array)
                if (w.type === 'flip-widget' && typeof state.editingViewIndex === 'number' && w.views) {
                  const updatedViews = [...w.views];
                  const viewIndex = state.editingViewIndex;
                  if (updatedViews[viewIndex]) {
                    updatedViews[viewIndex] = {
                      ...updatedViews[viewIndex],
                      childWidgetIds: [...(updatedViews[viewIndex].childWidgetIds || []), newWidget!.id]
                    };
                    console.warn('[DashboardStore] Updated views[' + viewIndex + '].childWidgetIds:', updatedViews[viewIndex].childWidgetIds);
                    return {
                      ...w,
                      views: updatedViews,
                    };
                  }
                }

                // Handle Flip Widget Back Side (legacy)
                if (w.type === 'flip-widget' && state.editingFlipSide === 'back') {
                  const updatedBackIds = [...(w.flipBackChildWidgetIds || []), newWidget!.id];
                  console.warn('[DashboardStore] Updated flipBackChildWidgetIds:', updatedBackIds);
                  return {
                    ...w,
                    flipBackChildWidgetIds: updatedBackIds,
                  };
                }
                // Handle Group Widget or Flip Widget Front Side
                if (isContainerWidgetType(w.type)) {
                  const updatedChildIds = [...(w.childWidgetIds || []), newWidget!.id];
                  console.warn('[DashboardStore] Updated childWidgetIds:', updatedChildIds);
                  return {
                    ...w,
                    childWidgetIds: updatedChildIds,
                  };
                }
              }
              return w;
            });

            return {
              dashboardConfig: {
                ...state.dashboardConfig,
                widgets: [...widgets, newWidget],
              },
            };
          } else {
            newWidget = {
              type: 'unknown',
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              ...baseWidget
            };
            return {
              dashboardConfig: {
                ...state.dashboardConfig,
                widgets: [...state.dashboardConfig.widgets, newWidget],
              },
            };
          }
        });
        get()._triggerSave();
        return newWidget;
      },
      addWidgets: (widgetsToAdd, position, groupId = null) => {
        get().pushUndoSnapshot();
        const idMap = new Map<string, string>();
        const deepCopiedWidgets: WidgetConfig[] = JSON.parse(JSON.stringify(widgetsToAdd));

        // First pass: generate new IDs for all widgets including children of groups
        function assignNewIds(widgets: WidgetConfig[]) {
          widgets.forEach(widget => {
            const oldId = widget.id;
            if (!idMap.has(oldId)) {
              const newId = nanoid();
              idMap.set(oldId, newId);
              if (isContainerWidgetType(widget.type)) {
                if (widget.childWidgetIds) {
                  const children = deepCopiedWidgets.filter(w => widget.childWidgetIds!.includes(w.id));
                  assignNewIds(children);
                }
                if (widget.flipBackChildWidgetIds) {
                  const children = deepCopiedWidgets.filter(w => widget.flipBackChildWidgetIds!.includes(w.id));
                  assignNewIds(children);
                }
                if (widget.views) {
                  widget.views.forEach(view => {
                    if (view.childWidgetIds) {
                      const children = deepCopiedWidgets.filter(w => view.childWidgetIds!.includes(w.id));
                      assignNewIds(children);
                    }
                  });
                }
              }
            }
          });
        }

        assignNewIds(deepCopiedWidgets);

        const positionedWidgets: WidgetConfig[] = [];
        const topLevelTemplateWidgets = deepCopiedWidgets.filter(w => !w.groupId);

        const minX = topLevelTemplateWidgets.length > 0 ? Math.min(...topLevelTemplateWidgets.map(w => w.x)) : 0;
        const minY = topLevelTemplateWidgets.length > 0 ? Math.min(...topLevelTemplateWidgets.map(w => w.y)) : 0;

        deepCopiedWidgets.forEach(originalWidget => {
          const newWidget: WidgetConfig = remapCollectionRefs({ ...originalWidget }, idMap);
          newWidget.id = idMap.get(originalWidget.id)!;

          if (groupId) { // Pasting inside a group editor
            if (!originalWidget.groupId) { // This is a top-level widget from the source
              newWidget.groupId = groupId;
              newWidget.x = Math.round(position.x + (originalWidget.x - minX));
              newWidget.y = Math.round(position.y + (originalWidget.y - minY));
            } else { // This is a child of a group from the source
              newWidget.groupId = idMap.get(originalWidget.groupId) || groupId;
            }
          } else { // Pasting on main canvas
            if (!originalWidget.groupId) { // This is a top-level widget from the source
              newWidget.x = Math.round(position.x + (originalWidget.x - minX));
              newWidget.y = Math.round(position.y + (originalWidget.y - minY));
              delete newWidget.groupId; // Ensure it has no groupId
            } else { // This is a child widget being pasted onto main canvas
              const newParentId = idMap.get(originalWidget.groupId!);
              if (newParentId) {
                newWidget.groupId = newParentId;
              } else {
                delete newWidget.groupId;
              }
            }
          }

          if (isContainerWidgetType(newWidget.type)) {
            if (newWidget.childWidgetIds) {
              newWidget.childWidgetIds = newWidget.childWidgetIds
                .map(childId => idMap.get(childId))
                .filter((id): id is string => !!id);
            }
            if (newWidget.flipBackChildWidgetIds) {
              newWidget.flipBackChildWidgetIds = newWidget.flipBackChildWidgetIds
                .map(childId => idMap.get(childId))
                .filter((id): id is string => !!id);
            }
            if (newWidget.views) {
              newWidget.views = newWidget.views.map(view => ({
                ...view,
                childWidgetIds: view.childWidgetIds
                  ? view.childWidgetIds.map(childId => idMap.get(childId)).filter((id): id is string => !!id)
                  : []
              }));
            }
          }
          // Stage rosters reference member groups by id — remap those that were
          // part of this paste; leave references to existing on-canvas groups.
          if (newWidget.type === 'stage-widget' && newWidget.stageMembers) {
            newWidget.stageMembers = newWidget.stageMembers.map(m => ({
              ...m,
              groupId: idMap.get(m.groupId) || m.groupId,
            }));
          }
          positionedWidgets.push(newWidget);
        });

        set(state => {
          if (!state.dashboardConfig) return state;

          let finalWidgets = [...state.dashboardConfig.widgets, ...positionedWidgets];

          if (groupId) {
            const groupWidgetIndex = finalWidgets.findIndex(w => w.id === groupId);
            if (groupWidgetIndex !== -1) {
              const groupWidget = { ...finalWidgets[groupWidgetIndex] };
              // CRITICAL: Only add TOP-LEVEL widgets as children of the target group/flip-widget
              // When adding a saved group, its internal children should keep their groupId pointing
              // to the group itself, NOT be added as direct children of the flip widget.
              const topLevelNewWidgets = positionedWidgets.filter(w => w.groupId === groupId);
              const newChildIds = topLevelNewWidgets.map(w => w.id);

              // Handle Flip Widget with Multi-View (modern views array)
              if (groupWidget.type === 'flip-widget' && typeof state.editingViewIndex === 'number' && groupWidget.views) {
                const updatedViews = [...groupWidget.views];
                const viewIndex = state.editingViewIndex;
                if (updatedViews[viewIndex]) {
                  updatedViews[viewIndex] = {
                    ...updatedViews[viewIndex],
                    childWidgetIds: [...(updatedViews[viewIndex].childWidgetIds || []), ...newChildIds]
                  };
                  groupWidget.views = updatedViews;
                }
              } else if (groupWidget.type === 'flip-widget' && state.editingFlipSide === 'back') {
                groupWidget.flipBackChildWidgetIds = [
                  ...(groupWidget.flipBackChildWidgetIds || []),
                  ...newChildIds,
                ];
              } else {
                groupWidget.childWidgetIds = [
                  ...(groupWidget.childWidgetIds || []),
                  ...newChildIds,
                ];
              }
              finalWidgets[groupWidgetIndex] = groupWidget;
            }
          }

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: finalWidgets,
            },
          };
        });
        get()._triggerSave();
      },

      removeWidget: (widgetId) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig) return state;

          const groupToRemove = state.dashboardConfig.widgets.find(w => w.id === widgetId && w.type === 'group');
          let idsToRemove = new Set<string>([widgetId]);

          if (groupToRemove && groupToRemove.childWidgetIds) {
            groupToRemove.childWidgetIds.forEach(id => idsToRemove.add(id));
          }
          if (groupToRemove && groupToRemove.flipBackChildWidgetIds) {
            groupToRemove.flipBackChildWidgetIds.forEach(id => idsToRemove.add(id));
          }

          const widgetsToRemove = state.dashboardConfig.widgets.filter(w => idsToRemove.has(w.id));
          const updatedWidgets = state.dashboardConfig.widgets.filter(w => !idsToRemove.has(w.id));

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: updatedWidgets,
            },
            selectedWidgetIds: state.selectedWidgetIds.filter((id) => !idsToRemove.has(id)),
            lastDeletedWidgets: widgetsToRemove,
          };
        });
        get()._triggerSave();
      },
      removeWidgets: (widgetIds) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig) return state;

          let allIdsToRemove = new Set<string>();

          const processForRemoval = (id: string) => {
            if (allIdsToRemove.has(id)) return;
            allIdsToRemove.add(id);
            const widget = state.dashboardConfig!.widgets.find(w => w.id === id);
            if (widget && isContainerWidgetType(widget.type)) {
              if (widget.childWidgetIds) {
                widget.childWidgetIds.forEach(childId => processForRemoval(childId));
              }
              if (widget.flipBackChildWidgetIds) {
                widget.flipBackChildWidgetIds.forEach(childId => processForRemoval(childId));
              }
            }
          };

          widgetIds.forEach(processForRemoval);

          const allRemovedWidgets = state.dashboardConfig.widgets.filter(w => allIdsToRemove.has(w.id));
          const updatedWidgets = state.dashboardConfig.widgets.filter(w => !allIdsToRemove.has(w.id));

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: updatedWidgets,
            },
            selectedWidgetIds: state.selectedWidgetIds.filter(id => !allIdsToRemove.has(id)),
            lastDeletedWidgets: allRemovedWidgets,
          };
        });
        get()._triggerSave();
      },
      duplicateWidget: (widgetId) => {
        get().pushUndoSnapshot();
        let newWidgets: WidgetConfig[] = [];
        set((state) => {
          if (!state.dashboardConfig) return state;

          const widgetsToDuplicate = get().getAllWidgetsInGroup(widgetId);
          if (widgetsToDuplicate.length === 0) return state;

          const idMap = new Map<string, string>();
          widgetsToDuplicate.forEach(w => idMap.set(w.id, nanoid()));

          newWidgets = widgetsToDuplicate.map(originalWidget => {
            const newWidget: WidgetConfig = remapCollectionRefs(JSON.parse(JSON.stringify(originalWidget)), idMap);
            newWidget.id = idMap.get(originalWidget.id)!;

            if (!originalWidget.groupId) { // Only adjust top-level widget position
              newWidget.x = Math.max(0, (originalWidget.x || 0) + 20);
              newWidget.y = Math.max(0, (originalWidget.y || 0) + 20);
            }

            if (newWidget.groupId && idMap.has(newWidget.groupId)) {
              newWidget.groupId = idMap.get(newWidget.groupId)!;
            } else {
              delete newWidget.groupId;
            }

            if (isContainerWidgetType(newWidget.type)) {
              if (newWidget.childWidgetIds) {
                newWidget.childWidgetIds = newWidget.childWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter(Boolean) as string[];
              }
              if (newWidget.flipBackChildWidgetIds) {
                newWidget.flipBackChildWidgetIds = newWidget.flipBackChildWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter(Boolean) as string[];
              }
              if (newWidget.views) {
                newWidget.views = newWidget.views.map(view => ({
                  ...view,
                  childWidgetIds: view.childWidgetIds
                    ? view.childWidgetIds.map(childId => idMap.get(childId)).filter(Boolean) as string[]
                    : []
                }));
              }
            }

            return newWidget;
          });

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: [...state.dashboardConfig.widgets, ...newWidgets],
            },
            selectedWidgetIds: [idMap.get(widgetId)!]
          };
        });
        get()._triggerSave();
        return newWidgets.find(w => w.id === get().selectedWidgetIds[0]) || null;
      },
      reorderWidgets: (draggedId, targetId) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig) return state;
          const { widgets } = state.dashboardConfig;
          const draggedIndex = widgets.findIndex(w => w.id === draggedId);
          const targetIndex = widgets.findIndex(w => w.id === targetId);
          if (draggedIndex === -1 || targetIndex === -1) return state;

          const reorderedWidgets = [...widgets];
          const [draggedItem] = reorderedWidgets.splice(draggedIndex, 1);
          const newTargetIndex = reorderedWidgets.findIndex(w => w.id === targetId);

          reorderedWidgets.splice(newTargetIndex, 0, draggedItem);

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: reorderedWidgets,
            }
          }
        });
        get()._triggerSave();
      },
      groupWidgets: (widgetIds, parentGroupId = null) => {
        get().pushUndoSnapshot();
        const newGroupId = nanoid();
        let groupWidget: WidgetConfig | null = null;
        set((state) => {
          if (!state.dashboardConfig || widgetIds.length < 2) return state;

          const widgetsToGroupDetails = state.dashboardConfig.widgets.filter(w => widgetIds.includes(w.id));
          if (widgetsToGroupDetails.length < 2) return state;

          const minX = Math.min(...widgetsToGroupDetails.map(w => w.x));
          const minY = Math.min(...widgetsToGroupDetails.map(w => w.y));
          const maxX = Math.max(...widgetsToGroupDetails.map(w => w.x + w.width));
          const maxY = Math.max(...widgetsToGroupDetails.map(w => w.y + w.height));

          const newWidth = maxX - minX;
          const newHeight = maxY - minY;

          groupWidget = {
            id: newGroupId,
            type: 'group',
            x: minX,
            y: minY,
            width: newWidth,
            height: newHeight,
            childWidgetIds: widgetsToGroupDetails.map(w => w.id),
            labelText: `Group (${widgetsToGroupDetails.length})`,
            groupId: parentGroupId || undefined, // Assign parent group ID
            transparentBackground: true,
          };

          const updatedWidgets = state.dashboardConfig.widgets.map(w => {
            if (widgetsToGroupDetails.find(selected => selected.id === w.id)) {
              return { ...w, groupId: newGroupId, x: w.x - minX, y: w.y - minY };
            }
            // If we're creating a nested group, add the new group to the parent's child list
            if (w.id === parentGroupId && w.type === 'group') {
              // Remove the old children, add the new group
              const oldChildIds = new Set(widgetsToGroupDetails.map(wg => wg.id));
              return {
                ...w,
                childWidgetIds: [...(w.childWidgetIds || []).filter(id => !oldChildIds.has(id)), newGroupId],
              };
            }
            return w;
          });

          return {
            dashboardConfig: { ...state.dashboardConfig, widgets: [...updatedWidgets, groupWidget] },
            selectedWidgetIds: [newGroupId],
          };
        });
        get()._triggerSave();
        return groupWidget;
      },
      duplicateWidgets: (widgetIds) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig) return state;

          const widgetsToDuplicate: WidgetConfig[] = [];
          const getFn = get();
          widgetIds.forEach(id => {
            widgetsToDuplicate.push(...getFn.getAllWidgetsInGroup(id));
          });

          if (widgetsToDuplicate.length === 0) return state;

          const idMap = new Map<string, string>();
          // Create new IDs for all widgets to be duplicated
          widgetsToDuplicate.forEach(w => idMap.set(w.id, nanoid()));

          const newWidgets = widgetsToDuplicate.map(originalWidget => {
            const newWidget: WidgetConfig = remapCollectionRefs(JSON.parse(JSON.stringify(originalWidget)), idMap);
            newWidget.id = idMap.get(originalWidget.id)!;

            const isTopLevelInSelection = !originalWidget.groupId || !idMap.has(originalWidget.groupId);

            if (isTopLevelInSelection) {
              newWidget.x = Math.max(0, (originalWidget.x || 0) + 20);
              newWidget.y = Math.max(0, (originalWidget.y || 0) + 20);
            }

            if (newWidget.groupId && idMap.has(newWidget.groupId)) {
              newWidget.groupId = idMap.get(newWidget.groupId)!;
            }

            if (isContainerWidgetType(newWidget.type)) {
              if (newWidget.childWidgetIds) {
                newWidget.childWidgetIds = newWidget.childWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter(Boolean) as string[];
              }
              if (newWidget.flipBackChildWidgetIds) {
                newWidget.flipBackChildWidgetIds = newWidget.flipBackChildWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter(Boolean) as string[];
              }
              if (newWidget.views) {
                newWidget.views = newWidget.views.map(view => ({
                  ...view,
                  childWidgetIds: view.childWidgetIds
                    ? view.childWidgetIds.map(childId => idMap.get(childId)).filter(Boolean) as string[]
                    : []
                }));
              }
            }

            return newWidget;
          });

          return {
            dashboardConfig: {
              ...state.dashboardConfig,
              widgets: [...state.dashboardConfig.widgets, ...newWidgets],
            },
            selectedWidgetIds: widgetIds.map(oldId => idMap.get(oldId)).filter(Boolean) as string[]
          };
        });
        get()._triggerSave();
      },
      ungroupWidget: (groupId) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig) return state;

          const groupWidget = state.dashboardConfig.widgets.find(w => w.id === groupId && isContainerWidgetType(w.type));
          if (!groupWidget) return state;

          const children = [
            ...(groupWidget.childWidgetIds || []),
            ...(groupWidget.flipBackChildWidgetIds || [])
          ];
          if (children.length === 0) return state;

          const groupX = groupWidget.x;
          const groupY = groupWidget.y;

          const widgetsAfterUngrouping = state.dashboardConfig.widgets
            .map(w => {
              if (w.groupId === groupId) {
                // Correctly create a new object without the groupId property
                const { groupId: removedGroupId, ...restOfWidget } = w;
                return {
                  ...restOfWidget,
                  x: groupX + w.x,
                  y: groupY + w.y,
                };
              }
              return w;
            })
            .filter(w => w.id !== groupId);

          return {
            dashboardConfig: { ...state.dashboardConfig, widgets: widgetsAfterUngrouping },
            selectedWidgetIds: [
              ...(groupWidget.childWidgetIds || []),
              ...(groupWidget.flipBackChildWidgetIds || [])
            ]
          };
        });
        get()._triggerSave();
      },
      updateWidgets: (widgetIds, updates) => {
        get().pushUndoSnapshot('update-multi');
        set((state) => {
          if (!state.dashboardConfig) return state;
          const updatedWidgets = state.dashboardConfig.widgets.map(w => {
            if (widgetIds.includes(w.id)) {
              return { ...w, ...updates };
            }
            return w;
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
        });
        get()._triggerSave();
      },
      addSharedCondition: (widgetIds, template, useOwnEntity) => {
        get().pushUndoSnapshot();
        const idSet = new Set(widgetIds);
        const sharedGroupId = `shared-${nanoid(8)}`;
        set((state) => {
          if (!state.dashboardConfig) return state;
          const widgets = state.dashboardConfig.widgets.map(w => {
            if (!idSet.has(w.id)) return w;
            const { id: _tid, sharedGroupId: _tsg, ...rest } = template;
            // Own-entity mode stores no entity id: each copy reads its widget's
            // entity (and follows it if the widget is re-bound later).
            const copy: ConditionConfig = {
              ...(useOwnEntity ? stripOwnEntities(rest) : rest),
              id: `cond-${nanoid(8)}`,
              sharedGroupId,
            };
            return {
              ...w,
              conditionalStylingEnabled: true,
              conditionalStylingConfigs: [...(w.conditionalStylingConfigs || []), copy],
            };
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      updateSharedCondition: (widgetIds, sharedGroupId, updates, useOwnEntity) => {
        get().pushUndoSnapshot(`shared-cond:${sharedGroupId}`);
        const idSet = new Set(widgetIds);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const widgets = state.dashboardConfig.widgets.map(w => {
            if (!idSet.has(w.id)) return w;
            const { id: _uid, sharedGroupId: _usg, ...rest } = updates;
            const existing = (w.conditionalStylingConfigs || []).some(c => c.sharedGroupId === sharedGroupId);
            if (existing) {
              const configs = (w.conditionalStylingConfigs || []).map(c => {
                if (c.sharedGroupId !== sharedGroupId) return c;
                const merged = { ...c, ...rest };
                return useOwnEntity ? stripOwnEntities(merged) : merged;
              });
              return { ...w, conditionalStylingConfigs: configs };
            }
            // UPSERT: a selected widget that doesn't carry this shared condition
            // yet gets it added — this is how membership grows (select members,
            // add a widget to the selection, Update on all).
            const added: ConditionConfig = {
              ...(useOwnEntity ? stripOwnEntities(rest) : rest),
              id: `cond-${nanoid(8)}`,
              sharedGroupId,
            };
            return {
              ...w,
              conditionalStylingEnabled: true,
              conditionalStylingConfigs: [...(w.conditionalStylingConfigs || []), added],
            };
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      removeSharedCondition: (widgetIds, sharedGroupId) => {
        get().pushUndoSnapshot();
        const idSet = new Set(widgetIds);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const widgets = state.dashboardConfig.widgets.map(w => {
            if (!idSet.has(w.id) || !w.conditionalStylingConfigs) return w;
            return { ...w, conditionalStylingConfigs: w.conditionalStylingConfigs.filter(c => c.sharedGroupId !== sharedGroupId) };
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      addSharedTransform: (widgetIds, transform) => {
        get().pushUndoSnapshot();
        const idSet = new Set(widgetIds);
        const sharedGroupId = `shared-${nanoid(8)}`;
        set((state) => {
          if (!state.dashboardConfig) return state;
          const widgets = state.dashboardConfig.widgets.map(w => {
            if (!idSet.has(w.id)) return w;
            const { id: _tid, sharedGroupId: _tsg, ...rest } = transform as any;
            const copy = { ...rest, id: `xf-${nanoid(8)}`, sharedGroupId } as TransformConfig;
            return { ...w, transforms: [...(w.transforms || []), copy] };
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      removeSharedTransform: (widgetIds, sharedGroupId) => {
        get().pushUndoSnapshot();
        const idSet = new Set(widgetIds);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const widgets = state.dashboardConfig.widgets.map(w => {
            if (!idSet.has(w.id) || !w.transforms) return w;
            return { ...w, transforms: w.transforms.filter(t => (t as any).sharedGroupId !== sharedGroupId) };
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      remapEntitiesOnWidgets: (widgetIds, mapping) => {
        if (Object.keys(mapping).length === 0) return;
        get().pushUndoSnapshot();
        const idSet = new Set(widgetIds);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const targets = state.dashboardConfig.widgets.filter(w => idSet.has(w.id));
          const remapped = new Map(remapEntities(targets, mapping).map(w => [w.id, w]));
          const widgets = state.dashboardConfig.widgets.map(w => remapped.get(w.id) || w);
          return { dashboardConfig: { ...state.dashboardConfig, widgets } };
        });
        get()._triggerSave();
      },
      alignWidgets: (widgetIds, alignment) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig || widgetIds.length < 2) return state;
          const widgetsToAlign = state.dashboardConfig.widgets.filter(w => widgetIds.includes(w.id));
          if (widgetsToAlign.length === 0) return state;

          let targetValue = 0;
          switch (alignment) {
            case 'left':
              targetValue = Math.min(...widgetsToAlign.map(w => w.x));
              break;
            case 'right':
              targetValue = Math.max(...widgetsToAlign.map(w => w.x + w.width));
              break;
            case 'top':
              targetValue = Math.min(...widgetsToAlign.map(w => w.y));
              break;
            case 'bottom':
              targetValue = Math.max(...widgetsToAlign.map(w => w.y + w.height));
              break;
            case 'center-x':
              const minX = Math.min(...widgetsToAlign.map(w => w.x));
              const maxX = Math.max(...widgetsToAlign.map(w => w.x + w.width));
              targetValue = minX + (maxX - minX) / 2;
              break;
            case 'center-y':
              const minY = Math.min(...widgetsToAlign.map(w => w.y));
              const maxY = Math.max(...widgetsToAlign.map(w => w.y + w.height));
              targetValue = minY + (maxY - minY) / 2;
              break;
          }

          const updatedWidgets = state.dashboardConfig.widgets.map(w => {
            if (widgetIds.includes(w.id)) {
              if (alignment === 'left') return { ...w, x: targetValue };
              if (alignment === 'right') return { ...w, x: targetValue - w.width };
              if (alignment === 'top') return { ...w, y: targetValue };
              if (alignment === 'bottom') return { ...w, y: targetValue - w.height };
              if (alignment === 'center-x') return { ...w, x: Math.round(targetValue - w.width / 2) };
              if (alignment === 'center-y') return { ...w, y: Math.round(targetValue - w.height / 2) };
            }
            return w;
          });

          return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
        });
        get()._triggerSave();
      },
      distributeWidgets: (widgetIds, axis, spacing) => {
        get().pushUndoSnapshot();
        set((state) => {
          // Spacing mode needs at least 2 widgets; auto (endpoint) mode needs at least 3.
          const minWidgets = spacing === undefined ? 3 : 2;
          if (!state.dashboardConfig || widgetIds.length < minWidgets) return state;
          const widgetsToDistribute = state.dashboardConfig.widgets.filter(w => widgetIds.includes(w.id));

          widgetsToDistribute.sort((a, b) => axis === 'x' ? a.x - b.x : a.y - b.y);

          const first = widgetsToDistribute[0];
          const last = widgetsToDistribute[widgetsToDistribute.length - 1];

          // Fixed-gap mode: keep the first widget in place and lay each subsequent
          // widget an exact `spacing` px after the previous widget's trailing edge.
          if (spacing !== undefined) {
            const updatedWidgetsMap = new Map();
            updatedWidgetsMap.set(first.id, first);
            let prevEnd = axis === 'x' ? first.x + first.width : first.y + first.height;
            for (let i = 1; i < widgetsToDistribute.length; i++) {
              const w = widgetsToDistribute[i];
              const pos = Math.round(prevEnd + spacing);
              if (axis === 'x') {
                updatedWidgetsMap.set(w.id, { ...w, x: pos });
                prevEnd = pos + w.width;
              } else {
                updatedWidgetsMap.set(w.id, { ...w, y: pos });
                prevEnd = pos + w.height;
              }
            }
            const updatedWidgets = state.dashboardConfig.widgets.map(w => updatedWidgetsMap.get(w.id) || w);
            return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
          }

          if (axis === 'x') {
            const totalWidthOfMiddleWidgets = widgetsToDistribute.slice(1, -1).reduce((sum, w) => sum + w.width, 0);
            const distanceBetweenEdges = last.x - (first.x + first.width);
            const numberOfGaps = widgetsToDistribute.length - 1;
            const gapSize = (distanceBetweenEdges - totalWidthOfMiddleWidgets) / numberOfGaps;

            let currentX = first.x + first.width + gapSize;
            const updatedWidgetsMap = new Map();
            updatedWidgetsMap.set(first.id, first);
            updatedWidgetsMap.set(last.id, last);

            for (let i = 1; i < widgetsToDistribute.length - 1; i++) {
              const w = widgetsToDistribute[i];
              updatedWidgetsMap.set(w.id, { ...w, x: Math.round(currentX) });
              currentX += w.width + gapSize;
            }
            const updatedWidgets = state.dashboardConfig.widgets.map(w => updatedWidgetsMap.get(w.id) || w);
            return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };

          } else {
            const totalHeightOfMiddleWidgets = widgetsToDistribute.slice(1, -1).reduce((sum, w) => sum + w.height, 0);
            const distanceBetweenEdges = last.y - (first.y + first.height);
            const numberOfGaps = widgetsToDistribute.length - 1;
            const gapSize = (distanceBetweenEdges - totalHeightOfMiddleWidgets) / numberOfGaps;

            let currentY = first.y + first.height + gapSize;
            const updatedWidgetsMap = new Map();
            updatedWidgetsMap.set(first.id, first);
            updatedWidgetsMap.set(last.id, last);

            for (let i = 1; i < widgetsToDistribute.length - 1; i++) {
              const w = widgetsToDistribute[i];
              updatedWidgetsMap.set(w.id, { ...w, y: Math.round(currentY) });
              currentY += w.height + gapSize;
            }
            const updatedWidgets = state.dashboardConfig.widgets.map(w => updatedWidgetsMap.get(w.id) || w);
            return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
          }
        });
        get()._triggerSave();
      },
      resizeWidgets: (widgetIds, type, target = 'max') => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig || widgetIds.length < 2) return state;
          const idSet = new Set(widgetIds);
          const widgetsToResize = state.dashboardConfig.widgets.filter(w => idSet.has(w.id));
          const dim: 'width' | 'height' = type === 'match-width' ? 'width' : 'height';
          const sizes = widgetsToResize.map(w => w[dim]);
          // target: 'max' → widest/tallest, 'min' → narrowest/shortest, number → exact px.
          const targetSize = typeof target === 'number'
            ? Math.max(1, Math.round(target))
            : target === 'min' ? Math.min(...sizes) : Math.max(...sizes);
          const updatedWidgets = state.dashboardConfig.widgets.map(w =>
            idSet.has(w.id) ? { ...w, [dim]: targetSize } : w
          );
          return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
        });
        get()._triggerSave();
      },
      stackWidgets: (widgetIds, direction) => {
        get().pushUndoSnapshot();
        set((state) => {
          if (!state.dashboardConfig || widgetIds.length < 2) return state;
          const widgetsToStack = state.dashboardConfig.widgets.filter(w => widgetIds.includes(w.id));

          widgetsToStack.sort((a, b) => direction === 'horizontal' ? a.x - b.x : a.y - b.y);

          const startX = widgetsToStack[0].x;
          const startY = widgetsToStack[0].y;
          const GAP = 10;

          let currentPos = direction === 'horizontal' ? startX : startY;
          const updatedWidgetsMap = new Map();

          widgetsToStack.forEach((w) => {
            if (direction === 'horizontal') {
              updatedWidgetsMap.set(w.id, { ...w, x: currentPos, y: startY });
              currentPos += w.width + GAP;
            } else {
              updatedWidgetsMap.set(w.id, { ...w, x: startX, y: currentPos });
              currentPos += w.height + GAP;
            }
          });

          const updatedWidgets = state.dashboardConfig.widgets.map(w => updatedWidgetsMap.get(w.id) || w);
          return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
        });
        get()._triggerSave();
      },
      updateDimensions: (width, height) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, width, height } : null }));
        get()._triggerSave();
      },
      updateDashboardBackgroundColor: (color) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, dashboardBackgroundColor: color } : null }));
        get()._triggerSave();
      },
      updateDashboardPageCount: (count) => {
        const clamped = Math.min(12, Math.max(1, Math.round(count) || 1));
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, pageCount: clamped } : null }));
        get()._triggerSave();
      },
      updateEnableFloatingDotsEffect: (enabled) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, enableFloatingDotsEffect: enabled } : null }));
        get()._triggerSave();
      },
      updateBackgroundEffect: (effect) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, backgroundEffect: effect } : null }));
        get()._triggerSave();
      },
      updateBackgroundEffectConditions: (rules) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, backgroundEffectConditions: rules } : null }));
        get()._triggerSave();
      },
      updateSceneLighting: (config) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, sceneLighting: config } : null }));
        get()._triggerSave();
      },
      updateEnableModernGradientEffect: (enabled) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, enableModernGradientEffect: enabled } : null }));
        get()._triggerSave();
      },
      updateEnableAnimatedGradientEffect: (enabled) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, enableAnimatedGradientEffect: enabled } : null }));
        get()._triggerSave();
      },
      updateFloatingDotsAnimationSpeed1: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, floatingDotsAnimationSpeed1: speed } : null }));
        get()._triggerSave();
      },
      updateFloatingDotsAnimationSpeed2: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, floatingDotsAnimationSpeed2: speed } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere1Speed: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere1Speed: speed } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere2Speed: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere2Speed: speed } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere3Speed: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere3Speed: speed } : null }));
        get()._triggerSave();
      },
      updateModernGradientGlowSpeed: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientGlowSpeed: speed } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere1HexColor1: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere1HexColor1: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere1HexColor2: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere1HexColor2: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere2HexColor1: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere2HexColor1: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere2HexColor2: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere2HexColor2: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere3HexColor1: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere3HexColor1: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientSphere3HexColor2: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientSphere3HexColor2: color } : null }));
        get()._triggerSave();
      },
      updateModernGradientGlowHexColor: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, modernGradientGlowHexColor: color } : null }));
        get()._triggerSave();
      },
      updateAnimatedGradientSpeed: (speed: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, animatedGradientSpeed: speed } : null }));
        get()._triggerSave();
      },
      updateAnimatedGradientColor1: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, animatedGradientColor1: color } : null }));
        get()._triggerSave();
      },
      updateAnimatedGradientColor2: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, animatedGradientColor2: color } : null }));
        get()._triggerSave();
      },
      updateAnimatedGradientColor3: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, animatedGradientColor3: color } : null }));
        get()._triggerSave();
      },
      updateAnimatedGradientColor4: (color: string) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, animatedGradientColor4: color } : null }));
        get()._triggerSave();
      },
      updateTransitionDurationMs: (duration: number) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, transitionDurationMs: duration } : null }));
        get()._triggerSave();
      },
      updateMediaDevicePairs: (pairs) => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, mediaDevicePairs: pairs } : null }));
        get()._triggerSave();
      },
      updateKioskLockSettings: (settings) => {
        set((state) => ({
          dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, ...settings } : null,
        }));
        get()._triggerSave();
      },
      updateConditionalNavConfig: (config) => {
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              conditionalNavConfig: {
                ...state.dashboardConfig.conditionalNavConfig,
                ...config,
              } as ConditionalNavigationConfig,
            }
            : null,
        }));
        get()._triggerSave();
      },
      updateConditionalVisibilityConfig: (config) => {
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              conditionalVisibilityConfig: {
                rules: [], // Ensure rules always exists as an array
                ...state.dashboardConfig.conditionalVisibilityConfig,
                ...config,
              } as ConditionalVisibilityConfig,
            }
            : null,
        }));
        get()._triggerSave();
      },
      setConditionalVisibilityOverrides: (overrides) => {
        set({ conditionalVisibilityOverrides: overrides });
      },
      applyVisibilityAction: (targetWidgetId, mode, autoHideSeconds) => {
        const state = get();
        const overrides = state.actionVisibilityOverrides;
        // Current effective visibility: explicit override wins, else the widget's
        // startHidden default (from config in the editor, or the WidgetRenderer
        // registry in the panel where store dashboardConfig isn't populated).
        const startHidden = state.dashboardConfig?.widgets?.find(w => w.id === targetWidgetId)?.startHidden
          ?? state.widgetStartHidden.get(targetWidgetId)
          ?? false;
        const current = overrides.has(targetWidgetId)
          ? overrides.get(targetWidgetId)!
          : startHidden;
        const nextHidden = mode === 'show' ? false : mode === 'hide' ? true : !current;

        // Clear any pending auto-hide for this widget; re-arm if we're showing it.
        const timers = actionVisibilityTimers;
        const existing = timers.get(targetWidgetId);
        if (existing) { clearTimeout(existing); timers.delete(targetWidgetId); }

        const next = new Map(overrides);
        next.set(targetWidgetId, nextHidden);
        set({ actionVisibilityOverrides: next });

        if (!nextHidden && autoHideSeconds && autoHideSeconds > 0) {
          const t = setTimeout(() => {
            actionVisibilityTimers.delete(targetWidgetId);
            const cur = get().actionVisibilityOverrides;
            const m = new Map(cur);
            m.set(targetWidgetId, true);
            set({ actionVisibilityOverrides: m });
          }, autoHideSeconds * 1000);
          timers.set(targetWidgetId, t);
        }
      },
      triggerFlipWidget: (targetWidgetId, flipBackSeconds, targetView) => {
        const cur = get().flipCommands;
        const prev = cur.get(targetWidgetId);
        const next = new Map(cur);
        next.set(targetWidgetId, { nonce: (prev?.nonce ?? 0) + 1, backSeconds: flipBackSeconds, targetView, at: Date.now() });
        set({ flipCommands: next });
      },
      unlockKiosk: (minutes) => {
        set({ kioskUnlockedUntil: minutes > 0 ? Date.now() + minutes * 60 * 1000 : null });
      },
      triggerCountdownWidget: (targetWidgetId, seconds) => {
        const cur = get().countdownCommands;
        const prev = cur.get(targetWidgetId);
        const next = new Map(cur);
        next.set(targetWidgetId, { nonce: (prev?.nonce ?? 0) + 1, seconds, at: Date.now() });
        set({ countdownCommands: next });
      },
      setConditionPreview: (preview) => {
        const { conditionPreview: cur, conditionCanvasEdit: edit } = get();
        const same = (a: { widgetId: string; ruleId: string; caseId?: string } | null, b: typeof a) =>
          a === b || (!!a && !!b && a.widgetId === b.widgetId && a.ruleId === b.ruleId && a.caseId === b.caseId);
        if (same(cur, preview)) return;
        // A canvas edit, and editing a state in place, only make sense while their rule is the one previewed.
        const editState = get().conditionEditState;
        set({
          conditionPreview: preview,
          ...(edit && !same(edit, preview) ? { conditionCanvasEdit: null } : {}),
          ...(editState && !same(editState, preview) ? { conditionEditState: null } : {}),
        });
      },
      setConditionEditState: (target) => {
        const cur = get().conditionEditState;
        if (!target) {
          if (!cur) return;
          set({ conditionEditState: null, conditionCanvasEdit: null, conditionPreview: null });
          return;
        }
        const widget = get().dashboardConfig?.widgets.find(w => w.id === target.widgetId);
        const overrides = widget ? findConditionOverrides(widget.conditionalStylingConfigs, target.ruleId, target.caseId) : null;
        if (!widget || !overrides) return;
        // Where the state already moves the widget, canvas drags and resizes edit that position too.
        const moves = ['x', 'y', 'width', 'height'].some(k => (overrides as Record<string, unknown>)[k] !== undefined);
        set({ conditionEditState: target, conditionPreview: target, conditionCanvasEdit: moves ? target : null });
      },
      setConditionCanvasEdit: (target) => {
        if (!target) {
          if (get().conditionCanvasEdit) set({ conditionCanvasEdit: null });
          return;
        }
        const widget = get().dashboardConfig?.widgets.find(w => w.id === target.widgetId);
        if (!widget) return;
        const seed = seedPositionOverride(widget, findConditionOverrides(widget.conditionalStylingConfigs, target.ruleId, target.caseId));
        if (Object.keys(seed).length > 0) get().updateConditionOverrides(target.widgetId, target.ruleId, target.caseId, seed);
        set({ conditionCanvasEdit: target, conditionPreview: target });
      },
      updateConditionOverrides: (widgetId, ruleId, caseId, patch) => {
        get().pushUndoSnapshot(`condover:${widgetId}:${ruleId}:${caseId ?? ''}`);
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              widgets: state.dashboardConfig.widgets.map((w) =>
                w.id === widgetId ? { ...w, conditionalStylingConfigs: patchConditionOverrides(w.conditionalStylingConfigs, ruleId, caseId, patch) } : w
              ),
            }
            : null,
        }));
        get()._triggerSave();
      },
      registerWidgetStartHidden: (widgetId, startHidden) => {
        const cur = get().widgetStartHidden;
        if (cur.get(widgetId) === startHidden) return; // no-op if unchanged
        const next = new Map(cur);
        next.set(widgetId, startHidden);
        set({ widgetStartHidden: next });
      },
      updateRefreshConfig: (config: Partial<RefreshConfig>) => {
        set((state) => ({
          dashboardConfig: state.dashboardConfig
            ? {
              ...state.dashboardConfig,
              refreshConfig: {
                ...state.dashboardConfig.refreshConfig,
                ...config,
              } as RefreshConfig,
            }
            : null,
        }));
        get()._triggerSave();
      },
      resetDashboardSetup: () => {
        set((state) => ({ dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, width: null, height: null } : null }));
        get()._triggerSave();
      },
      resizeGroupAndChildren: (groupId, newWidth, newHeight, baseline) => {
        // Coalesced: a whole drag collapses into one undo step.
        get().pushUndoSnapshot(`resize-group-${groupId}`);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const groupToResize = state.dashboardConfig.widgets.find((w) => w.id === groupId);
          if (!groupToResize || !isContainerWidgetType(groupToResize.type)) return state;

          // Scale from the drag-start baseline when provided — computing from
          // the current (already-rounded) state every tick compounds rounding
          // and makes children drift. Fall back to current state for one-shot
          // programmatic calls.
          const baseWidth = baseline?.width ?? groupToResize.width;
          const baseHeight = baseline?.height ?? groupToResize.height;
          if (!baseWidth || !baseHeight) return state;

          const scaleX = newWidth / baseWidth;
          const scaleY = newHeight / baseHeight;
          const scaledChildren = scaleGroupChildren(
            baseline?.widgets ?? state.dashboardConfig.widgets,
            groupId,
            scaleX,
            scaleY,
          );

          const updatedWidgets = state.dashboardConfig.widgets.map(w => {
            if (w.id === groupId) {
              return { ...w, width: Math.round(newWidth), height: Math.round(newHeight) };
            }
            const scaled = scaledChildren.get(w.id);
            return scaled ? { ...w, ...scaled } : w;
          });

          return {
            dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets },
          };
        });
        get()._triggerSave();
      },
      fitGroupToChildren: (groupId) => {
        get().pushUndoSnapshot(`fit-group-${groupId}`);
        set((state) => {
          if (!state.dashboardConfig) return state;
          const group = state.dashboardConfig.widgets.find(w => w.id === groupId);
          if (!group || !isContainerWidgetType(group.type)) return state;
          // Direct children only; their x/y are relative to the group origin.
          const children = state.dashboardConfig.widgets.filter(w => w.groupId === groupId);
          if (children.length === 0) return state;

          // Union of each child's ROTATION-AWARE bounding box (in group space).
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const c of children) {
            const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
            const rad = (c.rotation || 0) * Math.PI / 180;
            const rw = Math.abs(c.width * Math.cos(rad)) + Math.abs(c.height * Math.sin(rad));
            const rh = Math.abs(c.width * Math.sin(rad)) + Math.abs(c.height * Math.cos(rad));
            minX = Math.min(minX, cx - rw / 2);
            minY = Math.min(minY, cy - rh / 2);
            maxX = Math.max(maxX, cx + rw / 2);
            maxY = Math.max(maxY, cy + rh / 2);
          }
          const boundLeft = Math.round(minX), boundTop = Math.round(minY);
          const newWidth = Math.max(1, Math.round(maxX - minX));
          const newHeight = Math.max(1, Math.round(maxY - minY));

          const updatedWidgets = state.dashboardConfig.widgets.map(w => {
            if (w.id === groupId) {
              // Move the frame to the children's bounds; keep everything else on canvas.
              return { ...w, x: w.x + boundLeft, y: w.y + boundTop, width: newWidth, height: newHeight };
            }
            if (w.groupId === groupId) {
              // Shift children by the same delta so they don't move on screen.
              return { ...w, x: w.x - boundLeft, y: w.y - boundTop };
            }
            return w;
          });
          return { dashboardConfig: { ...state.dashboardConfig, widgets: updatedWidgets } };
        });
        get()._triggerSave();
      },
      enterEditMode: () => {
        // Offline = view/run only. Dashboards keep working (they talk to HA
        // directly), but edits need Dashable so changes can't silently queue
        // and conflict with edits made from another device.
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          toast({
            title: 'Editing needs a connection',
            description: 'You appear to be offline. Dashboards keep running locally, but connect to the internet to make edits.',
            variant: 'destructive',
          });
          return;
        }
        // Same rule when the user pressed "Disconnect from Dashable".
        if (useConnectivityStore.getState().manualOffline) {
          toast({
            title: 'Disconnected from Dashable',
            description: 'Dashboards keep running locally. Reconnect to Dashable (avatar menu) to make edits.',
            variant: 'destructive',
          });
          return;
        }
        set((state) => ({
          isEditing: true,
          isAppFullScreenMode: false,
          hiddenWidgetIds: new Set(),
          dashboardConfig: state.dashboardConfig ? { ...state.dashboardConfig, needsThumbnailUpdate: true } : null
        }));
      },
      exitEditMode: () => {
        get().flushSave(); // Flush any pending changes before exiting.
        set({ isEditing: false, isAppFullScreenMode: true, editingGroupId: null, hiddenWidgetIds: new Set(), conditionCanvasEdit: null, conditionPreview: null, conditionEditState: null });
      },
      enterGroupEditMode: (groupId) => {
        const state = get();
        const groupWidget = state.dashboardConfig?.widgets.find(w => w.id === groupId);
        let initialSelection: string[] = [];
        if (groupWidget && groupWidget.childWidgetIds && groupWidget.childWidgetIds.length > 0) {
          initialSelection = [groupWidget.childWidgetIds[0]];
        }
        // Entering a group edit FROM INSIDE another container editor (the store
        // currently holds that editor's mock config): snapshot the container's
        // context so save/cancel of the inner editor returns to it instead of
        // dropping onto the mock as if it were the dashboard.
        let nestedEditorStack = state.nestedEditorStack;
        if (state.editingGroupId && state.editingGroupId !== groupId && state.dashboardConfig?.id === 'universal-editor-mock') {
          nestedEditorStack = [...nestedEditorStack, {
            containerId: state.editingGroupId,
            containerType: state.editingGroupType,
            viewTitles: state.editingGroupViewTitles,
            activeIndex: typeof state.editingViewIndex === 'number' ? state.editingViewIndex : (state.editingFlipSide === 'back' ? 1 : 0),
            mockConfig: JSON.parse(JSON.stringify(state.dashboardConfig)) as DashboardConfig,
          }];
        }
        // Capture flip view titles for "flip to specific view" pickers inside
        // the editor (the mock config won't contain the container).
        const viewTitles = groupWidget?.type === 'flip-widget'
          ? ((groupWidget.views && groupWidget.views.length > 0)
            ? groupWidget.views.map((v, i) => v.title || `View ${i + 1}`)
            : ['Front', 'Back'])
          : null;
        // A collection's template binds to `collection:<id>:record`; keep the
        // source config around while the mock editor hides the container. A
        // group opened from INSIDE that template keeps the context.
        const editingCollection = groupWidget?.type === 'collection-widget'
          ? { widgetId: groupWidget.id, haConnectionId: groupWidget.haConnectionId, config: groupWidget.collectionConfig || { source: {} } }
          : (nestedEditorStack.length ? state.editingCollection : null);
        set({
          isEditing: true,
          isAppFullScreenMode: false,
          editingGroupId: groupId,
          editingGroupType: groupWidget?.type || null,
          editingGroupViewTitles: viewTitles,
          editingCollection,
          collectionPreviewIndex: groupWidget?.type === 'collection-widget' ? 0 : state.collectionPreviewIndex,
          nestedEditorStack,
          selectedWidgetIds: initialSelection,
          hiddenWidgetIds: new Set(),
          editingViewIndex: 0,
          editingFlipSide: 'front'
        });
      },
      exitGroupEditMode: (saveChanges = true) => {
        set({ editingGroupId: null, editingGroupType: null, editingGroupViewTitles: null, editingCollection: null, collectionPreviewIndex: 0, nestedEditorStack: [], selectedWidgetIds: [] });
        if (saveChanges) get()._triggerSave();
      },
      setEditingFlipSide: (side) => set({ editingFlipSide: side }),
      setEditingViewIndex: (index) => set({ editingViewIndex: index }),
      setSessionId: (sessionId) => set({ sessionId }),
      requestDimensionCapture: () => set({ dimensionCaptureRequest: { requestId: nanoid() } }),
      setDimensionCaptureRequest: (dimensionCaptureRequest) => set({ dimensionCaptureRequest }),
      undoLastDeletion: () => set((state) => {
        if (!state.dashboardConfig || state.lastDeletedWidgets.length === 0) return state;
        return {
          dashboardConfig: { ...state.dashboardConfig, widgets: [...state.dashboardConfig.widgets, ...state.lastDeletedWidgets] },
          lastDeletedWidgets: [],
        };
      }),

      pushUndoSnapshot: (coalesceKey) => {
        const state = get();
        // Only track history in edit mode — this keeps programmatic mutations
        // (e.g. a widget writing back its detected stream size) out of undo.
        if (!state.dashboardConfig || !state.isEditing) return;
        const now = HISTORY_NOW();
        // Coalesce rapid same-key snapshots (e.g. slider drag, nudge burst)
        // into the one already on the stack.
        if (
          coalesceKey &&
          state._lastSnapshotKey === coalesceKey &&
          now - state._lastSnapshotAt < HISTORY_COALESCE_MS
        ) {
          set({ _lastSnapshotAt: now });
          return;
        }
        const snapshot = [...state.dashboardConfig.widgets];
        const nextStack = [...state._undoStack, snapshot];
        if (nextStack.length > HISTORY_LIMIT) nextStack.shift();
        set({
          _undoStack: nextStack,
          _redoStack: [], // any new change invalidates redo
          _lastSnapshotKey: coalesceKey ?? null,
          _lastSnapshotAt: now,
        });
      },

      undo: () => {
        const state = get();
        if (!state.dashboardConfig || state._undoStack.length === 0) return;
        const previous = state._undoStack[state._undoStack.length - 1];
        const current = [...state.dashboardConfig.widgets];
        const previousIds = new Set(previous.map(w => w.id));
        set({
          dashboardConfig: { ...state.dashboardConfig, widgets: previous },
          _undoStack: state._undoStack.slice(0, -1),
          _redoStack: [...state._redoStack, current],
          _lastSnapshotKey: null,
          _lastSnapshotAt: 0,
          selectedWidgetIds: state.selectedWidgetIds.filter(id => previousIds.has(id)),
        });
        get()._triggerSave();
      },

      redo: () => {
        const state = get();
        if (!state.dashboardConfig || state._redoStack.length === 0) return;
        const next = state._redoStack[state._redoStack.length - 1];
        const current = [...state.dashboardConfig.widgets];
        const nextIds = new Set(next.map(w => w.id));
        set({
          dashboardConfig: { ...state.dashboardConfig, widgets: next },
          _redoStack: state._redoStack.slice(0, -1),
          _undoStack: [...state._undoStack, current],
          _lastSnapshotKey: null,
          _lastSnapshotAt: 0,
          selectedWidgetIds: state.selectedWidgetIds.filter(id => nextIds.has(id)),
        });
        get()._triggerSave();
      },

      canUndo: () => get()._undoStack.length > 0,
      canRedo: () => get()._redoStack.length > 0,

      setUserIdAndDashboardId: (userId, dashboardId) => {
        const currentState = get();
        // Only reset if IDs actually change to avoid wiping local edit state on re-renders
        if (currentState.currentUserId !== userId || currentState.currentDashboardId !== dashboardId) {
          // If we already have a cached config for this exact dashboard (from
          // localStorage persistence), keep it visible instead of showing a
          // spinner. Firestore's onSnapshot will replace it with fresh data
          // once the server responds — the transition is seamless.
          const cachedConfigMatchesDashboard = currentState.dashboardConfig?.id === dashboardId;
          set({
            currentUserId: userId,
            currentDashboardId: dashboardId,
            dashboardConfig: cachedConfigMatchesDashboard ? currentState.dashboardConfig : null,
            isLoadingInitial: !cachedConfigMatchesDashboard,
            selectedWidgetIds: [],
            lastDeletedWidgets: [],
            // editingGroupId: null, // Don't reset this here; it breaks the Group Editor flow where we switch to a mock dashboard (id: null) while keeping the edit state.
          });
        }
      },

      _triggerSave: () => {
        editActivity.lastMutationAt = Date.now();
        debouncedSave(get);
      },
      flushSave: async () => {
        // Many property fields commit onBlur; blurring the focused input first
        // fires that commit synchronously, so "type a value then save/exit
        // without clicking elsewhere" doesn't silently drop the value.
        if (get().isEditing && typeof document !== 'undefined') {
          const ae = document.activeElement as HTMLElement | null;
          if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
            ae.blur();
          }
        }
        (debouncedSave as any).flush();
      },

      saveWidgetAsTemplate: async (widgetId: string, templateName: string, existingTemplateId?: string) => {
        const { currentUserId, dashboardConfig } = get();
        if (!currentUserId || !dashboardConfig) return;

        const widgetsToSave = get().getAllWidgetsInGroup(widgetId);
        if (widgetsToSave.length === 0) return;

        const deepCopiedWidgets = JSON.parse(JSON.stringify(widgetsToSave));

        if (existingTemplateId) {
          // Overwrite an existing template's contents in place, preserving its
          // identity (createdAt, description, previewImage) so it stays the
          // same entry in the Saved tab rather than accumulating duplicates.
          const existingRef = doc(db, 'users', currentUserId, 'savedWidgets', existingTemplateId);
          await setDoc(existingRef, {
            name: templateName,
            widgets: deepCopiedWidgets,
            updatedAt: serverTimestamp(),
          }, { merge: true });
          return;
        }

        const templateData = {
          name: templateName,
          widgets: deepCopiedWidgets,
          createdAt: serverTimestamp(),
        };

        const templateDocRef = doc(collection(db, 'users', currentUserId, 'savedWidgets'));
        await setDoc(templateDocRef, templateData);
      },

      copyWidgetsToOtherDashboard: async (targetDashboardId, widgetsToCopy) => {
        const { currentUserId } = get();
        if (!currentUserId) {
          toast({ title: "Error", description: "You must be logged in.", variant: "destructive" });
          return false;
        }

        try {
          const targetDashboardDocRef = doc(db, USERS_COLLECTION_NAME, currentUserId, DASHBOARDS_SUBCOLLECTION_NAME, targetDashboardId);
          const targetDashboardSnap = await getDoc(targetDashboardDocRef);

          if (!targetDashboardSnap.exists()) {
            toast({ title: "Error", description: "Target dashboard not found.", variant: "destructive" });
            return false;
          }

          const targetDashboardData = targetDashboardSnap.data() as DashboardConfig;
          const existingWidgets = targetDashboardData.widgets || [];

          const idMap = new Map<string, string>();
          const allWidgetsToCopy = widgetsToCopy.flatMap(w => get().getAllWidgetsInGroup(w.id));

          allWidgetsToCopy.forEach(widget => {
            idMap.set(widget.id, nanoid());
          });

          const newWidgetsForTarget = allWidgetsToCopy.map(originalWidget => {
            const newWidget: WidgetConfig = remapCollectionRefs(JSON.parse(JSON.stringify(originalWidget)), idMap);
            newWidget.id = idMap.get(originalWidget.id)!;
            if (newWidget.groupId && idMap.has(newWidget.groupId)) {
              newWidget.groupId = idMap.get(newWidget.groupId);
            }
            if (isContainerWidgetType(newWidget.type)) {
              if (newWidget.childWidgetIds) {
                newWidget.childWidgetIds = newWidget.childWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter((id): id is string => !!id);
              }
              if (newWidget.flipBackChildWidgetIds) {
                newWidget.flipBackChildWidgetIds = newWidget.flipBackChildWidgetIds
                  .map(childId => idMap.get(childId))
                  .filter((id): id is string => !!id);
              }
              if (newWidget.views) {
                newWidget.views = newWidget.views.map(view => ({
                  ...view,
                  childWidgetIds: view.childWidgetIds
                    ? view.childWidgetIds.map(childId => idMap.get(childId)).filter((id): id is string => !!id)
                    : []
                }));
              }
            }
            return newWidget;
          });

          await setDoc(targetDashboardDocRef, {
            widgets: [...existingWidgets, ...newWidgetsForTarget],
            updatedAt: serverTimestamp(),
          }, { merge: true });

          return true;
        } catch (error) {
          console.error("Error copying widgets:", error);
          toast({ title: "Copy Failed", description: (error as Error).message, variant: "destructive" });
          return false;
        }
      },

      getAllWidgetsInGroup: (startWidgetId: string): WidgetConfig[] => {
        const { dashboardConfig } = get();
        if (!dashboardConfig) return [];
        const allWidgetsMap = new Map(dashboardConfig.widgets.map(w => [w.id, w]));
        const collectedIds = new Set<string>();
        getAllWidgetsInGroupRecursive(startWidgetId, allWidgetsMap, collectedIds);
        return Array.from(collectedIds).map(id => allWidgetsMap.get(id)!);
      },

      toggleWidgetVisibility: (widgetId: string) => {
        set(state => {
          const newHiddenIds = new Set(state.hiddenWidgetIds);
          if (newHiddenIds.has(widgetId)) {
            newHiddenIds.delete(widgetId);
          } else {
            newHiddenIds.add(widgetId);
          }
          return { hiddenWidgetIds: newHiddenIds };
        });
      },
    }),
    {
      name: 'dashboard-storage',
      version: 2,
      partialize: (state) => {
        // We only persist a subset of the state to localStorage
        const {
          dashboardConfig,
          selectedWidgetIds,
          // isEditing, // Removing isEditing from persistence to prevent sticky edit state
          isAppFullScreenMode,
          // editingGroupId, // Also removing editingGroupId
        } = state;
        return {
          dashboardConfig,
          selectedWidgetIds,
          // isEditing,
          isAppFullScreenMode,
          // editingGroupId,
        };
      },
    }
  )
);

// Add event listener for beforeunload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    // This is synchronous and might not complete for async operations,
    // but it's the best we can do. The debounced function's internal
    // timer will be cleared, so we need to call its flush method.
    (debouncedSave as any).flush();
  });
}

