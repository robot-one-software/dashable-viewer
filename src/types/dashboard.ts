
'use client';

import type { Timestamp } from 'firebase/firestore';

export interface HACallServiceMessage {
  type: 'call_service';
  domain: string;
  service: string;
  service_data?: Record<string, any>;
  target?: {
    entity_id?: string | string[];
    device_id?: string | string[];
    area_id?: string | string[];
  };
}

export interface RefreshConfig {
  mode: 'off' | 'interval' | 'specificTimes';
  intervalMinutes?: number;
  specificTimes?: string[]; // e.g., ["01:00", "13:00"]
}

export interface MediaPreset {
  id: string; // Firestore document ID
  name: string; // User-defined name for the preset
  createdAt: Timestamp;
  media_content_id: string;
  media_content_type: string;
  media_title?: string;
  media_artist?: string;
  media_album_name?: string;
  entity_picture?: string; // URL to artwork
}

export interface CaseTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'caseTransform';
  caseType: 'uppercase' | 'lowercase' | 'titlecase' | 'sentencecase';
}

export interface DateFormatTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'dateFormat';
  outputFormat: string;
  dateFormatOnlyMatch?: boolean;
}

export interface RoundTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'round';
  decimalPlaces?: number;
}

export interface ScaleTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'scale';
  /** value * factor + offset — e.g. factor 1/86400 turns seconds into days. */
  factor?: number;
  offset?: number;
}

export interface CelsiusToFahrenheitTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'celsiusToFahrenheit';
}

export interface FahrenheitToCelsiusTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'fahrenheitToCelsius';
}

export interface WidgetView {
  id: string; // Unique ID for the view (e.g., nanoid)
  label?: string; // Optional label for the view (e.g., "Front", "Back", "Step 1")
  childWidgetIds: string[];
  backgroundColor?: string;
  // Per-view override properties?
  // For now let's keep it simple.
}

export interface ReplaceTransform {
  id: string;
  type: 'replace';
  find: string;
  replace: string;
  occurrence: 'all' | 'first' | 'last';
}

export interface ConcatenateTransform {
  id: string;
  type: 'concatenate';
  prefixText?: string;
  suffixText?: string;
  prefixEntityId?: string;
  prefixAttributePath?: string;
  suffixEntityId?: string;
  suffixAttributePath?: string;
}

export interface OrdinalizeTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'ordinalize';
  occurrence: 'all' | 'first' | 'last';
}


export interface PercentageTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'percentage';
  /** The raw value that equals 100% — 1 for 0..1 fractions (default), 255 for
   * brightness, 1000 for a raw scale, etc. */
  maxValue?: number;
  decimalPlaces?: number;
  /** Append the % sign (default true). */
  showSymbol?: boolean;
}

export interface TimeTransform {
  id: string;
  /** Set when this transform was applied to several widgets at once. */
  sharedGroupId?: string;
  type: 'time';
  /** duration: the value is a length of time; since/until: a moment measured from now (live). */
  mode: 'duration' | 'since' | 'until';
  /** A unit for a number, 'auto-text' for "1h 20m", or 'clock' for "3:07". */
  outputUnit: import('@/lib/timeValue').TimeUnit | 'auto-text' | 'clock';
  /** How a bare number is read (default: the entity's unit, else seconds). */
  sourceUnit?: import('@/lib/timeValue').TimeSourceUnit;
  /** Decimal places for a numeric unit (default 1). */
  decimals?: number;
}

// In the future, this can be a union of different transform types
export type TransformConfig = DateFormatTransform | CaseTransform | RoundTransform | ScaleTransform | CelsiusToFahrenheitTransform | FahrenheitToCelsiusTransform | ReplaceTransform | ConcatenateTransform | OrdinalizeTransform | PercentageTransform | TimeTransform;


/** Every comparison the condition engine (src/lib/conditions) understands.
 * The first ten are the original set; between/in/within came with date support. */
export type ConditionOperator =
  | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'includes' | 'not_includes' | 'is_null' | 'is_not_null'
  | 'between' | 'not_between' | 'in' | 'not_in' | 'within' | 'not_within';

/** What `value` (and `value2`) hold. 'literal' is text or a number; 'datetime'
 * a picker's "YYYY-MM-DDTHH:MM"; 'time' an expression relative to the clock
 * ("now-10m", "today", "start_of_week", "end_of_month+1d"); 'entity' another
 * entity's value (compareEntityId / compareAttributePath). */
export type ConditionValueKind = 'literal' | 'datetime' | 'time' | 'entity';

/** What a clock-sourced clause reads: the instant, the local time of day
 * (compared as HH:MM), the lowercase weekday name, or the local date. */
export type ConditionClockField = 'now' | 'time' | 'weekday' | 'date' | 'monthday';

/** One comparison. Shared by a rule's clauses, a legacy flat rule (which IS one
 * clause) and a case rule's source (the case supplies operator/value). */
export interface ConditionClauseFields {
  /** 'entity' (default) reads an entity; 'clock' reads the wall clock. */
  source?: 'entity' | 'clock';
  /** Undefined means the widget's own entity: that is how a condition shared
   * across several widgets in "each widget's own entity" mode is stored. */
  entityId?: string;
  /** 'state', 'attributes.x', or the pseudo paths 'last_changed' / 'last_updated'. */
  attributePath?: string;
  clockField?: ConditionClockField;
  /** Compare an entity's date by month and day only (birthdays, seasons). */
  ignoreYear?: boolean;
  operator?: ConditionOperator;
  value?: string;
  /** Upper bound for between / not_between. */
  value2?: string;
  valueKind?: ConditionValueKind;
  compareEntityId?: string;
  compareAttributePath?: string;
}

export interface ConditionClause extends ConditionClauseFields {
  id: string;
  /** Invert this clause ("… but not D"). */
  negate?: boolean;
}

/** A branch of a case rule: its match plus the overrides applied when it is the
 * first case to match. `isDefault` marks the "otherwise" branch. */
export interface ConditionCase {
  id: string;
  label?: string;
  operator?: ConditionOperator;
  value?: string;
  value2?: string;
  valueKind?: ConditionValueKind;
  compareEntityId?: string;
  compareAttributePath?: string;
  isDefault?: boolean;
  overrides: ConditionOverrides;
}

export interface ConditionConfig extends ConditionClauseFields {
  id: string;
  /** Set when this condition was applied to several widgets at once, so the
   * shared copies can be edited/removed together across the selection. */
  sharedGroupId?: string;
  /** 'rule' (default): the clauses decide whether the overrides below apply.
   * 'case': the source fields pick a value and the first matching case's own
   * overrides apply (exactly one branch). */
  kind?: 'rule' | 'case';
  /** Optional name shown in the panel. */
  label?: string;
  /** Switched off in the panel: the rule is kept but never applies. */
  disabled?: boolean;
  /** How the clauses combine; default 'all'. */
  match?: 'all' | 'any';
  /** When present these replace the flat entityId/attributePath/operator/value
   * clause stored on the rule itself (older dashboards). */
  clauses?: ConditionClause[];
  cases?: ConditionCase[];

  // Style overrides
  buttonText?: string; // For button widget
  labelText?: string; // For label widget
  customText?: string; // For slider widget text

  textColor?: string;
  backgroundColor?: string;
  opacity?: number;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  // Text style overrides (src/lib/textStyle.ts); unset = the widget's own.
  fontStyle?: import('@/lib/textStyle').FontStyle;
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: import('@/lib/textStyle').TextTransform;
  textDecoration?: import('@/lib/textStyle').TextDecoration;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  rotation?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  borderRadiusTopLeft?: number;
  borderRadiusTopRight?: number;
  borderRadiusBottomRight?: number;
  borderRadiusBottomLeft?: number;
  borderColor?: string;
  borderWidth?: number;
  imageOpacity?: number;
  imageScale?: number;
  animationType?: 'none' | 'fade' | 'rotate' | 'rotate-reverse' | 'shimmer' | 'glitch' | 'bass';
  animationDuration?: number;
  animationRotationSpeed?: number;

  // IconWidget specific overrides
  iconSourceType?: 'lucide' | 'emoji';
  emojiCharacter?: string;
  iconName?: string;
  iconColor?: string;
  iconFillColor?: string;
  iconSize?: number;

  // SliderWidget specific overrides
  trackColor?: string;
  barColor?: string;
  thumbColor?: string;
  hideThumb?: boolean;
  sliderTrackColorOn?: string;
  sliderTrackColorOff?: string;
  sliderTextColorOn?: string;
  sliderTextColorOff?: string;

  // Position & Size overrides
  x?: number;
  y?: number;
  width?: number;
  height?: number;

  hideWidget?: boolean;
  /** Widget is hidden UNLESS this condition matches (inverse of hideWidget). */
  showWidget?: boolean;
  disableSpecialEffects?: boolean;

  // ImageWidget specific overrides
  /** Visual box: override the animated background effect when the condition is
   * met. `{type:'none'}` forces it OFF; undefined leaves the base effect. */
  overrideBoxBackgroundEffect?: import('@/lib/backgroundEffects').BackgroundEffectConfig;
  /** Visual box: override the scene lighting while the condition is met
   * (off, a different preset, or a fixed time of day). */
  overrideSceneLighting?: import('@/lib/sceneLighting').SceneLightingOverride;
  overrideImageSourceType?: 'url' | 'entity';
  overrideImageUrlOrAttribute?: string;
  overrideImageTransitionType?: 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down';
  overrideImageTransitionDuration?: number;

  // RingClockWidget specific overrides
  ringClockOnOffState?: 'on' | 'off';

  // LightSourceWidget specific overrides
  lightColor?: string;
  /** 0–100 */
  lightBrightness?: number;
  /** Force the light on or off while the condition holds, whatever the bound entity says. */
  lightOn?: 'on' | 'off';
}

/** The override half of a condition: what a matched rule or case applies. */
export type ConditionOverrides = Omit<ConditionConfig,
  | 'id' | 'sharedGroupId' | 'kind' | 'label' | 'disabled' | 'match' | 'clauses' | 'cases'
  | keyof ConditionClauseFields>;

/** One matched rule or case as the widgets consume it: its overrides plus the
 * rule id (and case id) that produced them. */
/** One colour setting of a widget taken from an entity (see src/lib/colorBindings). */
export interface ColorBinding {
  id: string;
  /** The colour setting it drives: 'backgroundColor', 'textColor', 'borderColor', 'iconColor', or any colour key the widget has. */
  target: string;
  /** Where the colour comes from; the widget's own entity when left out. */
  entityId?: string;
  /** 'state' or 'attributes.x'. The value may be a hex colour (with or without #), rgb(), [r, g, b], or a list of colours. */
  attributePath?: string;
  /** Which colour of a list (0 = first). */
  index?: number;
  /** 'contrast' gives black or white, whichever reads on the colour: for text over a bound background. */
  mode?: 'color' | 'contrast';
  /** 0 to 1: how solid the colour is. */
  alpha?: number;
  /** Used while the entity gives no colour. */
  fallback?: string;
}

export interface MatchedCondition extends ConditionOverrides {
  id: string;
  caseId?: string;
  /** The entity the rule read (its source clause, or the widget's own), for
   * overrides that mean "this condition's entity" such as the Image swap. */
  entityId?: string;
}

export interface ConditionalNavigationRule {
  id: string;
  /** 'entity' (default) fires when the entity condition transitions to met;
   * 'time' fires at a local wall-clock time on selected days (like an alarm). */
  triggerType?: 'entity' | 'time';
  /** Per-rule trigger entity; falls back to the config-level entity (legacy). */
  entityId?: string;
  attributePath?: string;
  operator?: ConditionOperator;
  value: string; // The value to compare against
  /** time trigger: "HH:MM" local time. */
  timeAt?: string;
  /** time trigger: days of week (0=Sun..6=Sat); empty/undefined = every day. */
  timeDays?: number[];
  /** What the rule navigates to. Defaults to 'dashboard' when absent (legacy). */
  targetType?: 'dashboard' | 'page';
  dashboardId: string; // The dashboard to navigate to (when targetType = 'dashboard')
  /** Springboard page on THIS dashboard (when targetType = 'page'): 1-based
   * page number, or relative next/prev. */
  targetPage?: number | 'next' | 'prev';
  /** How the automatic return arms after this rule fires. While armed it also
   * suspends the idle return, so a rule can hold a page longer than idle would.
   * (legacy: returnWhenCleared true = 'whenCleared') */
  returnMode?: 'none' | 'whenCleared' | 'afterSeconds';
  returnAfterSeconds?: number;
  returnWhenCleared?: boolean;
  /** Where the return goes; default = the dashboard/page showing when the rule
   * fired. */
  returnDashboardId?: string;
  returnPage?: number | 'next' | 'prev';
}


export interface ConditionalNavigationConfig {
  haConnectionId?: string;
  entityId?: string;
  attributePath?: string;
  rules: ConditionalNavigationRule[];
  /** Idle return: with no touches/keys for this many seconds, navigate to the
   * idle target (0/unset = off). */
  idleReturnSeconds?: number;
  idleReturnTargetType?: 'dashboard' | 'page';
  idleReturnDashboardId?: string;
  idleReturnPage?: number | 'next' | 'prev';
}

/** A physical speaker exposed as up to two entities (native + Music Assistant),
 * merged so widgets can control it as one and always see the active source. */
export interface MediaDevicePair {
  id: string;
  name: string;
  /** The native integration entity (apple_tv / sonos / cast / …). */
  nativeEntityId?: string;
  /** The Music Assistant entity for the same speaker. */
  maEntityId?: string;
}

export interface ConditionalVisibilityRule {
  id: string;
  operator?: ConditionOperator;
  value: string;
  action: 'hide' | 'transparency';
  transparencyValue?: number; // 0-100, used when action is 'transparency'
  targetMode: 'selected' | 'not_selected'; // Apply to selected widgets, or everything NOT selected
  targetWidgetIds: string[]; // The "selected" widgets
}

export interface ConditionalVisibilityConfig {
  haConnectionId?: string;
  entityId?: string;
  attributePath?: string;
  rules: ConditionalVisibilityRule[];
}

export interface AudioConfig {
  enabled?: boolean;
  mode?: 'sound' | 'tts';
  soundUrl?: string;
  ttsText?: string;
  scheduleMode?: 'interval' | 'onThe';
  frequencyMinutes?: number;
  onTheMinuteInterval?: 15 | 30 | 60;
  activeDays?: number[]; // 0 for Sunday, 6 for Saturday
  activeStartTime?: string; // "HH:mm" format
  activeEndTime?: string; // "HH:mm" format
  announceOnValueChange?: boolean;
  volumeMode?: 'global' | 'custom';
  customVolume?: number; // 0 to 1
}

export interface MediaPresetButtonConfig {
  presetId?: string;
  /** Embedded copy of the assigned preset so the widget works without
   * Firestore (HA panel / offline). Auto-refreshed while the widget renders
   * in the web app, where the live preset library is available. */
  preset?: {
    name: string;
    media_content_id: string;
    media_content_type: string;
    media_title?: string | null;
    media_artist?: string | null;
    media_album_name?: string | null;
    entity_picture?: string | null;
  };
  customName?: string;
  showArtwork?: boolean;
  showButtonText?: boolean;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string;
  textColor?: string;
  artworkPosition?: 'background' | 'left' | 'right';
  textAlign?: 'left' | 'center' | 'right';
  backgroundColor?: string;
  borderRadiusTopLeft?: number;
  borderRadiusTopRight?: number;
  borderRadiusBottomLeft?: number;
  borderRadiusBottomRight?: number;
}

export interface ActionToggleTarget {
  id: string; // Unique ID for this configuration entry
  targetWidgetId?: string;
  toggledX?: number;
  toggledY?: number;
  toggledWidth?: number;
  toggledHeight?: number;
  widgetAId?: string; // Source widget for swap/move
  widgetBId?: string; // Target widget for swap/move
  swapProperties?: boolean;
}

export interface StageMemberRule {
  id: string;
  entityId?: string;
  attributePath?: string;
  operator?: ConditionOperator;
  value?: string;
  /** 'require': member is only active while this rule matches (all require
   *  rules must pass). 'boost': adds `boost` to the member's priority while
   *  matching — e.g. a camera jumping to the hero slot on motion. */
  kind?: 'require' | 'boost';
  boost?: number;
}

export interface StageMember {
  id: string;
  /** The member widget's id (a group, or any individual top-level widget). */
  groupId: string;
  priority?: number;
  rules?: StageMemberRule[];
  /** When true, the member stays visible at its own canvas position and only
   * disappears from there WHILE it occupies a stage slot (e.g. camera
   * thumbnails that snap to the stage on motion and return afterwards).
   * Default false = classic backstage member, never shown at home. */
  showWhenOffstage?: boolean;
}

export interface PlaceholderAction {
  id: string;
  conditionEntityId?: string;
  conditionAttributePath?: string;
  conditionOperator?: ConditionOperator;
  conditionValue?: string;
  targetWidgetId?: string;
  hideWidget?: boolean;
}

export interface VisualBoxAction {
  id: string;
  actionType?: 'serviceCall' | 'navigateToDashboard' | 'toggleWidgetProperties' | 'goToPage' | 'toggleWidgetVisibility' | 'flipWidget' | 'startCountdown' | 'unlockKiosk' | 'wait' | 'stepValue';

  /** stepValue: raise or lower an entity's number (a thermostat's target, a
   * light's brightness, a volume, a helper) by `stepAmount`; negative lowers.
   * Lights and volume step in percent. `stepAttributePath` picks which number
   * where an entity has several; the limits tighten the entity's own. */
  stepEntityId?: string;
  stepAttributePath?: string;
  stepAmount?: number;
  stepMin?: number;
  stepMax?: number;
  /** goToPage: 1-based page number, or relative next/prev. */
  targetPage?: number | 'next' | 'prev';

  /** wait step: pause the sequence for N seconds (async — never blocks the UI). */
  waitSeconds?: number;

  // For toggleWidgetVisibility
  visibilityTargetWidgetId?: string;
  visibilityMode?: 'toggle' | 'show' | 'hide';
  visibilityAutoHideSeconds?: number;

  // For flipWidget
  flipTargetWidgetId?: string;
  flipBackSeconds?: number;
  flipTargetView?: number | 'next' | 'prev';

  // For startCountdown
  countdownTargetWidgetId?: string;
  countdownDurationSeconds?: number;

  // For unlockKiosk: minutes the kiosk controls stay unlocked (0 = re-lock now).
  unlockMinutes?: number;

  // For serviceCall
  haConnectionId?: string;
  serviceTargetEntityId?: string;
  serviceDomain?: string;
  serviceName?: string;
  serviceData?: string;

  // For navigateToDashboard
  targetDashboardId?: string;
  navigateToFullScreen?: boolean;

  // For toggleWidgetProperties
  actionToggleType?: 'manual' | 'swap';
  actionToggleTargets?: ActionToggleTarget[];
}


// ---------------------------------------------------------------------------
// Collection widget: a container whose children are the design for ONE record
// of an array read from an entity attribute. The container steps through the
// records (rotate / ticker / feed) and each child binds to record fields via
// the synthetic `collection:<widgetId>:record` entity (src/lib/collection.ts).
// ---------------------------------------------------------------------------
export type CollectionDisplayStyle = 'rotate' | 'slide' | 'ticker' | 'feed' | 'grid';
export type CollectionTransition = 'none' | 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'flip-horizontal' | 'flip-vertical';

export interface CollectionFilter {
  id: string;
  /** Dotted path inside a record, e.g. 'category' or 'media.type'. */
  path: string;
  operator: ConditionOperator;
  value?: string;
  value2?: string;
}

// Curator widget: one ha-curator feed sensor rendered as a news block.
// Layout and content options live in `curatorConfig`; typography uses the
// standard font keys for headlines plus `curator*` keys for the other text.
// @see src/lib/curator.ts
export type CuratorLayout = 'list' | 'grid' | 'feature' | 'rotate' | 'headlines';
export type CuratorImagePosition = 'left' | 'right' | 'top' | 'background' | 'none';
export type CuratorImageAspect = '16:9' | '4:3' | '3:2' | '1:1' | 'auto';
export type CuratorTimeFormat = 'relative' | 'time' | 'date' | 'datetime';
export type CuratorSort = 'importance' | 'newest';
export type CuratorTransition = 'fade' | 'slide' | 'none';
export interface CuratorConfig {
  layout?: CuratorLayout;
  /** Header title; empty = the feed's name. */
  title?: string;
  showHeader?: boolean;
  showUpdated?: boolean;
  showStatus?: boolean;
  maxStories?: number;
  columns?: number;
  sort?: CuratorSort;
  /** Only stories in these categories; empty = all. */
  categories?: string[];
  showImages?: boolean;
  imagePosition?: CuratorImagePosition;
  imageAspect?: CuratorImageAspect;
  imageFit?: 'cover' | 'contain';
  imageWidth?: number;
  imageRadius?: number;
  showHeadline?: boolean;
  showSummary?: boolean;
  showSource?: boolean;
  showCategory?: boolean;
  showPublished?: boolean;
  showBreaking?: boolean;
  showRank?: boolean;
  divider?: boolean;
  timeFormat?: CuratorTimeFormat;
  headlineLines?: number;
  summaryLines?: number;
  dense?: boolean;
  rotateInterval?: number;
  rotateTransition?: CuratorTransition;
  pauseOnHover?: boolean;
  showDots?: boolean;
  tapAction?: 'url' | 'none';
  accentColor?: string;
  breakingColor?: string;
  chipTextColor?: string;
  dividerColor?: string;
  emptyText?: string;
  padding?: number;
  gap?: number;
}

export interface CollectionConfig {
  source: {
    entityId?: string;
    /** 'attributes.stories' — the array (or JSON string) to read. */
    attributePath?: string;
    /** The attribute holds a JSON string rather than a native array. */
    parseJson?: boolean;
    /** Record field used as the record entity's state (default: the index). */
    stateField?: string;
    /** Record field that identifies a record across refreshes. */
    idField?: string;
  };
  transform?: {
    filters?: CollectionFilter[];
    sort?: { path: string; direction: 'asc' | 'desc'; as?: 'auto' | 'number' | 'text' | 'datetime' };
    limit?: number;
    /** Show a single record by position (after filter/sort/limit). */
    index?: number;
  };
  display?: {
    style?: CollectionDisplayStyle;
    /** rotate / slide / grid: how long each record (or page) stays. */
    displayDurationMs?: number;
    transitionDurationMs?: number;
    transition?: CollectionTransition;
    /** ticker: px per second. */
    tickerSpeed?: number;
    tickerDirection?: 'left' | 'right';
    /** ticker / feed: the record cell size along the scroll axis. */
    itemWidth?: number;
    itemHeight?: number;
    gap?: number;
    pauseOnHover?: boolean;
    /** Record field holding a URL that a tap on the record opens (live mode). */
    linkPath?: string;
    emptyText?: string;
    /** slide: records on screen at once (default 1) and the axis they line up on. */
    visible?: number;
    slideDirection?: 'horizontal' | 'vertical';
    /** grid: the page layout; pages turn on the timer when there are more records. */
    columns?: number;
    rows?: number;
    /** rotate / slide / grid: an input_number (1 = first record) or input_select
     * (option position) that picks the record shown, like Flip's view entity. */
    indexEntityId?: string;
    /** Live-mode gestures on rotate / slide / grid: swipe (default on) and a
     * tap on the left / right half (default off) step the records. */
    swipe?: boolean;
    tapSteps?: boolean;
  };
}


export interface WidgetView {
  id: string;
  title: string;
  width?: number;
  height?: number;
  x: number;
  y: number;
  zIndex?: number;
}

/** One extra ring of a radial gauge. */
/** One more line or bar set on a Chart widget (the first comes from the widget's own entity). */
export interface ChartSeriesConfig {
  id: string;
  entityId?: string;
  /** An attribute to chart instead of the state. */
  attribute?: string;
  name?: string;
  color?: string;
}

/** One slice, bar or row of a Breakdown widget. */
export interface BreakdownItemConfig {
  id: string;
  entityId?: string;
  attribute?: string;
  name?: string;
  color?: string;
}

export interface RadialRingConfig {
  id: string;
  entityId?: string;
  valueAttributePath?: string;
  minValue?: number;
  maxValue?: number;
  color?: string;
  endColor?: string;
}

export interface WidgetConfig {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  customDisplayName?: string;
  customRoomName?: string;
  haConnectionId?: string;

  // Style Template Linking
  // @see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
  // @see src/hooks/useStyleTemplate.ts for application logic
  styleTemplateId?: string;
  styleTemplateMode?: 'link' | 'copy';

  entityId?: string;
  displayAttribute?: string;
  imageAttribute?: string;
  imageFit?: 'cover' | 'contain' | 'fill' | 'scale-down' | 'none';
  /** Focal point when the fit crops (CSS object-position). Default centre. */
  imagePosition?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top left' | 'top right' | 'bottom left' | 'bottom right';
  imageOpacity?: number;
  imageScale?: number;
  // Fallback picture: another entity's attribute when imageFallbackEntityId
  // is set, else a static URL. Used when the main source has no URL or its
  // picture fails to load. @see src/lib/imageSource.ts
  imageFallbackEntityId?: string;
  imageFallbackAttribute?: string;
  /** What shows while there is no picture: nothing (default), the last picture, or a placeholder. */
  imageMissingBehavior?: 'nothing' | 'keep-last' | 'placeholder';
  // Opacity gradient (a CSS mask over the picture). Opaque up to
  // imageGradientStart %, fading to imageGradientEndOpacity % at imageGradientEnd %.
  imageGradientEnabled?: boolean;
  imageGradientDirection?: string;      // CSS direction, e.g. 'to right'
  imageGradientShape?: 'linear' | 'radial';
  imageGradientStart?: number;          // 0–100, default 50
  imageGradientEnd?: number;            // 0–100, default 100
  imageGradientEndOpacity?: number;     // 0–100, default 0
  imageBorderRadiusTopLeft?: number;
  imageBorderRadiusTopRight?: number;
  imageBorderRadiusBottomRight?: number;
  imageBorderRadiusBottomLeft?: number;
  // Chroma-key background removal (image widget): pixels near the key colour
  // become transparent. Processed once per image on a canvas; non-destructive.
  imageChromaKeyEnabled?: boolean;
  imageChromaKeyColor?: string;
  imageChromaKeyTolerance?: number; // 0–100
  imageChromaKeySoftness?: number;  // 0–100 (edge feather)
  // Edge cropping (image widget): percent trimmed from each side before the
  // image is fitted/scaled. Runs in the same one-time canvas pass as keying.
  imageCropTop?: number;    // 0–49
  imageCropRight?: number;  // 0–49
  imageCropBottom?: number; // 0–49
  imageCropLeft?: number;   // 0–49
  // Linear gauge (display-only animated bar). Reuses minValue/maxValue,
  // progressColor/trackColor, segments, showValue/showUnit/unitText and the
  // centerText*/unitText* font fields shared with the radial gauge.
  linearGaugeOrientation?: 'horizontal' | 'vertical';
  linearGaugeStyle?: 'solid' | 'bars' | 'dots' | 'retro';
  linearGaugeSegmentCount?: number;   // cells for bars/dots/retro
  linearGaugeSegmentGap?: number;     // px between cells
  linearGaugeColorMode?: 'value' | 'spectrum';
  linearGaugeRounded?: boolean;
  linearGaugeGlow?: boolean;
  linearGaugeThicknessPct?: number;   // bar cross-axis thickness, % of available
  linearGaugeShowTicks?: boolean;
  linearGaugeTickCount?: number;      // number of intervals
  linearGaugeShowTickLabels?: boolean;
  linearGaugeTickFontSize?: number;
  linearGaugeTickColor?: string;
  linearGaugeDecimals?: number;
  /** Show the value as a percent of the min→max range (e.g. 0.25 on a 0–1
   * gauge displays "25%"). Overrides the unit with "%". */
  linearGaugeShowAsPercent?: boolean;

  // Speaker Group widget (which rooms play the main player's music)
  /** The rooms offered. The main player is `entityId`. */
  speakerEntities?: string[];
  speakerLayout?: 'rows' | 'chips';
  /** Put the main player first in the list (it is always playing). Default true. */
  speakerShowMain?: boolean;
  /** A volume bar on every row (rows layout). Default true. */
  speakerShowVolume?: boolean;
  /** "All" and "None" above the speakers. Default true. */
  speakerShowAll?: boolean;
  /** A "move the music here" button on every other speaker (Music Assistant). Default false. */
  speakerShowTransfer?: boolean;
  speakerTitle?: string;
  speakerActiveColor?: string;
  speakerTrackColor?: string;

  // Status Grid widget (many entities' health at a glance; fills itself from a filter)
  /** Only entities from this integration ("uptime_kuma", "unifi"…). Needs the registry. */
  statusIntegration?: string;
  /** Only this domain, or several separated by commas. */
  statusDomain?: string;
  statusDeviceClass?: string;
  /** Part of a name or entity id; `*` stands for anything; commas separate alternatives. */
  statusMatch?: string;
  statusAreaId?: string;
  statusLabelId?: string;
  /** States an entity must be able to take (its `options` attribute lists them all). */
  statusCanBe?: string[];
  /** Entities always shown, whatever the filter says. */
  statusEntities?: string[];
  /** Entities never shown. */
  statusExcludeEntities?: string[];
  /** The user's own readings of a state: `{ degraded: 'warn' }`. */
  statusLevels?: Record<string, import('@/lib/statusGrid').StatusLevel>;
  /** For numbers: from this value on it is a warning / a problem. */
  statusWarnAt?: number;
  statusBadAt?: number;
  /** Numbers get worse as they fall (a battery). Default false. */
  statusLowIsBad?: boolean;
  statusLayout?: 'grid' | 'list' | 'summary' | 'bar' | 'tree' | 'map';
  /** Tree: drawn top-down, left-to-right, or in rings around the top. */
  statusTreeShape?: import('@/lib/statusTree').TreeShape;
  /** Tree: joined by the network's own links (what each device is plugged into), or grouped by area. */
  statusTreeBy?: import('@/lib/statusTree').TreeBy;
  /** Tree: what is connected to each device: nothing, a count, or every client as a leaf. */
  statusTreeClients?: import('@/lib/statusTree').TreeClients;
  /** Map: the whole world, or just the part that holds the places. */
  statusMapView?: 'world' | 'fit';
  /** Map: land as a field of dots, or as filled outlines. */
  statusMapStyle?: 'dots' | 'land';
  /** Map: lines from home to every other place (from the first place when home is not on the map). */
  statusMapLinks?: boolean;
  /** Map: where things that fit no place go: Home Assistant's home, or nowhere. */
  statusMapRest?: 'home' | 'hide';
  /** Map: the places, each with a spot and a rule for what belongs there. */
  statusPlaces?: import('@/lib/statusMap').StatusPlace[];
  statusShape?: import('@/lib/statusGrid').StatusShape;
  statusStyle?: 'filled' | 'outline' | 'soft';
  /** What a tile says. Hidden by itself when the tiles are too small. Default 'name'. */
  statusLabel?: 'none' | 'name' | 'detail' | 'both';
  /** The second value: the state, how long it has been so, or another entity of the same device. */
  statusDetail?: import('@/lib/statusGrid').StatusDetail;
  /** Which other entity of the device: what the integration calls it, or how its id ends ("response_time"). */
  statusDetailKey?: string;
  statusSort?: 'name' | 'worst' | 'none';
  /** 'problems' leaves the healthy ones out. Default 'all'. */
  statusShow?: 'all' | 'problems';
  statusLimit?: number;
  /** The largest a tile may grow, in pixels. */
  statusMaxSize?: number;
  /** The space between tiles in pixels; left out, it follows the tile size. */
  statusGap?: number;
  /** Draw the healthy tiles faintly, so the others stand out. Default false. */
  statusDimOk?: boolean;
  /** Make the tiles with a problem pulse. Default false. */
  statusPulse?: boolean;
  statusShowHeader?: boolean;
  statusTitle?: string;
  /** Summary layout: the one-line verdict above the counts. Default true. */
  statusShowHeadline?: boolean;
  /** Text when "problems only" finds none. */
  statusEmptyText?: string;
  statusOkColor?: string;
  statusWarnColor?: string;
  statusBadColor?: string;
  statusInfoColor?: string;
  statusOffColor?: string;

  // Music Browser widget (Music Assistant: search, a shelf of the library, or the queue)
  musicMode?: 'library' | 'search' | 'queue';
  musicMediaType?: import('@/lib/musicAssistant').MaMediaType;
  musicFavoritesOnly?: boolean;
  musicOrderBy?: string;
  /** How many to show: library items, or queue items. */
  musicLimit?: number;
  musicSearchTypes?: import('@/lib/musicAssistant').MaMediaType[];
  /** Results per kind in a search. */
  musicSearchLimit?: number;
  musicLibraryOnly?: boolean;
  /** A search that is already typed in when the widget opens. */
  musicInitialQuery?: string;
  musicLayout?: 'grid' | 'list';
  /** Width of a grid tile in px. */
  musicTileSize?: number;
  musicEnqueue?: import('@/lib/musicAssistant').MaEnqueue;
  musicRadioMode?: boolean;
  musicShowTitle?: boolean;
  musicTitle?: string;
  musicPlaceholder?: string;
  musicEmptyText?: string;
  musicErrorText?: string;
  musicAccentColor?: string;
  musicTileColor?: string;
  musicSecondaryColor?: string;

  // Breakdown widget (several entities right now)
  breakdownKind?: 'donut' | 'pie' | 'radial' | 'ranked' | 'range' | 'heatmap' | 'dots';
  breakdownSource?: 'list' | 'label' | 'area';
  breakdownItems?: BreakdownItemConfig[];
  breakdownLabelId?: string;
  breakdownAreaId?: string;
  /** With a label or an area: keep only this kind of entity ("sensor") and device class ("power"). */
  breakdownDomain?: string;
  breakdownDeviceClass?: string;
  breakdownSort?: 'desc' | 'asc' | 'name' | 'none';
  breakdownLimit?: number;
  breakdownOther?: boolean;
  breakdownShowTotal?: boolean;
  breakdownTotalLabel?: string;
  breakdownLegend?: 'auto' | 'right' | 'below' | 'off';
  breakdownShowValues?: boolean;
  /** Ring or bar thickness, as a percentage of the room there is. */
  breakdownThickness?: number;
  breakdownGap?: number;
  breakdownRounded?: boolean;
  breakdownColorMode?: 'palette' | 'single' | 'value';
  breakdownPalette?: string;
  breakdownColor?: string;
  breakdownTrackColor?: string;
  /** The value a full bar or ring stands for (empty = the largest value shown). */
  breakdownMax?: number;
  breakdownMin?: number;
  breakdownDecimals?: number;
  /** Range bars and heatmap: how far back to look. */
  breakdownRange?: '24h' | '7d' | '30d';
  /** Dot grid: which states light a dot (empty = on, open, home, above zero…). */
  breakdownActiveState?: string;
  breakdownCaption?: string;

  // Trend piece (how a value changed since some time ago)
  trendPeriod?: '1h' | '6h' | '24h' | '7d' | '30d' | '1y';
  trendShow?: 'percent' | 'change' | 'both';
  /** Which direction is good news (green): up, down, or neither. */
  trendGood?: 'up' | 'down' | 'neutral';
  trendArrow?: boolean;
  trendShowWording?: boolean;
  /** Replaces the automatic "vs yesterday". */
  trendWording?: string;
  trendUpColor?: string;
  trendDownColor?: string;
  trendPercentDecimals?: number;
  trendChangeDecimals?: number;

  // Chart widget (history over time)
  chartKind?: 'area' | 'line' | 'bars' | 'step' | 'timeline';
  chartRange?: 'auto' | '1h' | '6h' | '24h' | '3d' | '7d' | '30d' | '90d' | '1y';
  chartGroupBy?: 'auto' | '5min' | 'hour' | 'day' | 'week' | 'month';
  chartAggregate?: 'auto' | 'mean' | 'sum' | 'min' | 'max' | 'last';
  chartSeries?: ChartSeriesConfig[];
  chartSeriesName?: string;
  /** No axes, no padding, edge to edge: the form to place inside your own card. */
  chartBare?: boolean;
  chartCurve?: 'smooth' | 'straight';
  chartColorMode?: 'solid' | 'gradient' | 'value';
  chartColor?: string;
  chartGradientEndColor?: string;
  chartFill?: boolean;
  chartFillOpacity?: number;
  chartLineWidth?: number;
  chartNowDot?: boolean;
  chartExtremes?: boolean;
  chartCompare?: boolean;
  chartGoalValue?: number;
  chartGoalEntityId?: string;
  chartGoalColor?: string;
  chartYMin?: number;
  chartYMax?: number;
  chartDecimals?: number;
  chartAxisColor?: string;
  chartAxisFontSize?: number;
  chartHover?: boolean;
  /** Past the maximum: stop at full, start a second bar over the first, or change colour. */
  linearGaugeOverflow?: 'stop' | 'lap' | 'color';
  linearGaugeOverflowColor?: string;
  /** A marker line on the bar: a fixed value, or another entity's value. */
  linearGaugeGoalValue?: number;
  linearGaugeGoalEntityId?: string;
  linearGaugeGoalColor?: string;
  /** A lighter band behind the bar from a low to a high (today's min and max, say). */
  linearGaugeRangeLow?: number;
  linearGaugeRangeHigh?: number;
  linearGaugeRangeLowEntityId?: string;
  linearGaugeRangeHighEntityId?: string;
  linearGaugeRangeColor?: string;
  /** A second value drawn as a thin line beside the bar (yesterday, a target, another room). */
  linearGaugeCompareEntityId?: string;
  linearGaugeCompareColor?: string;
  // Needle gauge overhaul: arc drawing mode + spring/colour options.
  // 'bands' = hard segment bands (legacy default), 'blend' = smooth gradient
  // arc through the ranges, 'fill' = arc fills to the value in the blended colour.
  gaugeArcMode?: 'bands' | 'blend' | 'fill';
  gaugeGlow?: boolean;
  gaugeValueColorFollows?: boolean;
  /** Decimal places for the gauge value. Unset = legacy heuristic (1 for temperature paths, up to 2 otherwise). */
  gaugeDecimals?: number;
  // Radial progress overhaul.
  // 'value' = one colour that changes with the value, 'spectrum' = the colour
  // ranges painted around the arc, 'gradient' = start colour to end colour along it.
  radialColorMode?: 'value' | 'spectrum' | 'gradient';
  radialSegmented?: boolean;
  radialSegmentCount?: number;
  radialSegmentGapDeg?: number;
  radialGlow?: boolean;
  radialValueColorFollows?: boolean;
  // Radial Gauge: the one ring / dial / needle gauge. A radial-progress widget
  // is a radial gauge with every field below unset, and a gauge-widget is read
  // through resolveRadialGauge() (src/lib/radialGauge.ts), so both keep working.
  /** Last preset applied in the panel (only highlights the preset button). */
  radialPreset?: 'ring' | 'dial' | 'needle' | 'segments' | 'ticks' | 'dot';
  /** Where zero sits: degrees clockwise from 12 o'clock. */
  radialStartAngle?: number;
  /** How far the arc runs, 30-360 degrees. */
  radialSweep?: number;
  radialDirection?: 'cw' | 'ccw';
  radialCaps?: 'round' | 'flat';
  radialIndicator?: 'fill' | 'needle' | 'dot';
  /** A dial: drag the ring to set the entity's number (see entityControl). */
  radialControl?: boolean;
  /** 'bands' and 'blend' paint the colour ranges over the whole arc. */
  radialTrack?: 'solid' | 'segments' | 'ticks' | 'bands' | 'blend' | 'none';
  radialGradientEndColor?: string;
  /** What happens past the maximum: stop at full, lap over the start, or change colour. */
  radialOverflow?: 'stop' | 'lap' | 'color';
  radialOverflowColor?: string;
  /** 'percent' shows the share of the range, 'surplus' shows what is beyond the maximum once over it. */
  radialValueDisplay?: 'value' | 'percent' | 'surplus';
  radialValuePosition?: 'center' | 'below';
  radialShowMinMax?: boolean;
  /** Small line of text under the value. */
  radialCaption?: string;
  /** Extra rings inside the first one, each with its own entity, range and colour. */
  radialRings?: RadialRingConfig[];
  // Animated background effect inside a visual box (same system as the
  // dashboard-level backgroundEffect; rendered behind the box's content).
  boxBackgroundEffect?: import('@/lib/backgroundEffects').BackgroundEffectConfig | null;
  /** Scene lighting over the box's background: an ambient tint and key light
   * that follow the time of day, the sun or an entity (src/lib/sceneLighting). */
  sceneLighting?: import('@/lib/sceneLighting').SceneLightingConfig | null;
  labelText?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  // Text style (src/lib/textStyle.ts): italic, line height (unitless),
  // letter spacing (px), case and decoration. Unset keeps the widget's own.
  fontStyle?: import('@/lib/textStyle').FontStyle;
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: import('@/lib/textStyle').TextTransform;
  textDecoration?: import('@/lib/textStyle').TextDecoration;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  textColor?: string;
  customText?: string;
  groupId?: string;
  childWidgetIds?: string[];

  transparentBackground?: boolean;
  /** 0–100: partial transparency for the BACKGROUND only (text/content stays
   *  opaque). 100/unset = solid. Applied via color-mix so any color format
   *  works. Currently honored by Label and Entity Value. */
  backgroundOpacity?: number;
  noBorder?: boolean;
  borderRadius?: number; // Kept for backward compatibility, new widgets use individual corners
  borderRadiusTopLeft?: number;
  borderRadiusTopRight?: number;
  borderRadiusBottomRight?: number;
  borderRadiusBottomLeft?: number;
  rotation?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  borderColor?: string;
  borderWidth?: number;
  backgroundColor?: string;
  backgroundColorOpacity?: number; // New for chart widget background
  opacity?: number;

  animationType?: 'none' | 'fade' | 'rotate' | 'rotate-reverse' | 'shimmer' | 'glitch' | 'bass';
  animationDuration?: number; // for fade, shimmer, glitch
  animationRotationSpeed?: number; // for rotate

  // Auto-hide properties (Entity Value, Group — see src/hooks/useAutoHide)
  autoHideEnabled?: boolean;
  autoHideTimeoutSeconds?: number;
  autoHideAnimation?: 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right';
  /** Which entity timestamp restarts the timer: any update (default) or a state change only. */
  autoHideTrigger?: import('@/lib/autoHide').AutoHideTrigger;
  /** Group: 'state' (default) or 'attributes.<name>' — watch that attribute of the watched entity instead. */
  autoHideValuePath?: string;
  /** Group: let its widgets paint past the group's bounds (light glows, edge-fade spill, shadows), as they would ungrouped. */
  groupAllowOverflow?: boolean;

  // Time values (Gauge, Linear Gauge, Radial Progress — see src/lib/timeValue)
  /** Read the value as a number (default), a duration, or a moment measured from now. */
  valueTimeMode?: import('@/lib/timeValue').TimeValueMode;
  /** Slider, Radial Gauge dial: take min, max and step from the entity (a
   * thermostat's own limits) instead of the numbers typed here. */
  rangeFromEntity?: boolean;
  /** The unit the gauge shows the time in (default minutes). */
  valueTimeUnit?: import('@/lib/timeValue').TimeUnit;
  /** How a bare number or two-part clock is read: the entity's unit ('auto'), a fixed unit, or 'hh:mm'. */
  valueTimeSourceUnit?: import('@/lib/timeValue').TimeSourceUnit;

  // Text flow (Entity Value, Label — see src/lib/textFlow)
  /** Wrap (default) or keep the text on one line. */
  textFlow?: import('@/lib/textFlow').TextFlow;
  /** What happens to text that does not fit the box: clip (default), ellipsis, bounce, marquee. */
  textOverflowBehavior?: import('@/lib/textFlow').TextOverflowBehavior;
  /** Bounce/marquee speed in px per second (default 40). */
  textScrollSpeed?: number;
  /** Pause at each end of a bounce / before each marquee loop, ms (default 1500). */
  textScrollPauseMs?: number;


  // Background effect properties
  enableFloatingDotsEffect?: boolean;
  enableModernGradientEffect?: boolean;
  enableAnimatedGradientEffect?: boolean;
  // New animated background system (takes precedence over the legacy booleans
  // above when set): effect id + colours/density/speed/opacity/size options.
  backgroundEffect?: import('@/lib/backgroundEffects').BackgroundEffectConfig | null;
  enableGlassEffect?: boolean;
  enableLiquidGlassEffect?: boolean;
  enableLiftedPanelEffect?: boolean;
  enableSunkenPanelEffect?: boolean;
  enableInnerShadowEffect?: boolean;
  panelPadding?: number;
  floatingDotsAnimationSpeed1?: number;
  floatingDotsAnimationSpeed2?: number;

  modernGradientSphere1Speed?: number;
  modernGradientSphere2Speed?: number;
  modernGradientSphere3Speed?: number;
  modernGradientGlowSpeed?: number;
  modernGradientSphere1HexColor1?: string;
  modernGradientSphere1HexColor2?: string;
  modernGradientSphere2HexColor1?: string;
  modernGradientSphere2HexColor2?: string;
  modernGradientSphere3HexColor1?: string;
  modernGradientSphere3HexColor2?: string;
  modernGradientGlowHexColor?: string;

  animatedGradientSpeed?: number;
  animatedGradientColor1?: string;
  animatedGradientColor2?: string;
  animatedGradientColor3?: string;
  animatedGradientColor4?: string;

  glassEffectColor?: string;
  glassEffectAlpha?: number;
  glassEffectBlur?: number;
  glassEffectOutlineWidth?: number;
  glassEffectOutlineColor?: string;

  // Liquid Glass effect properties
  liquidGlassBlur?: number;
  liquidGlassRefractionStrength?: number;
  liquidGlassTintColor?: string;
  liquidGlassTintOpacity?: number;
  liquidGlassSpecularIntensity?: number;
  liquidGlassSaturation?: number;
  liquidGlassBorderOpacity?: number;

  // Lifted panel effect properties
  liftedPanelShadowColor1?: string;
  liftedPanelShadowColor2?: string;
  liftedPanelBlur?: number;
  liftedPanelSpread?: number;
  liftedPanelOffsetY?: number;
  liftedPanelOffsetX?: number;

  // Sunken panel effect properties
  sunkenPanelShadowColor1?: string;
  sunkenPanelShadowColor2?: string;
  sunkenPanelInset?: number;
  sunkenPanelBlur?: number;

  // Inner Shadow effect properties
  innerShadowColor1?: string;
  innerShadowColor2?: string;
  innerShadowOffsetX?: number;
  innerShadowOffsetY?: number;
  innerShadowBlur?: number;

  // Cropping properties
  cropTop?: number;
  cropRight?: number;
  cropBottom?: number;
  cropLeft?: number;

  enableClickThrough?: boolean;

  // Perspective properties
  perspective?: number;
  rotateX?: number;
  rotateY?: number;
  rotateZ?: number;

  // Toggle Slider Specific
  trackColorOn?: string;
  trackColorOff?: string;
  textColorOn?: string;
  textColorOff?: string;
  showIcon?: boolean;
  useLightColorForTrack?: boolean;
  toggleSliderShowColorPicker?: boolean; // Show color picker on track click (default true if useLightColorForTrack)
  toggleSliderShowText?: boolean; // Show the name/custom text on the track (default true)
  /** Reverse the on/off mapping (e.g. covers: slider ON = closed). */
  toggleSliderInvert?: boolean;
  knobColorOn?: string;
  knobColorOff?: string;
  colorSelectionDuration?: number;
  additionalEntityIds?: string[];

  // Power Button Specific
  powerButtonOffColor?: string;
  powerButtonBorderColorOff?: string;
  powerButtonShadowColorOff?: string;
  powerButtonOnColor?: string;
  powerButtonBorderColorOn?: string;
  powerButtonGlowColor?: string;
  powerButtonScaleFactor?: number;

  minValue?: number;
  maxValue?: number;
  step?: number;
  trackColor?: string;
  barColor?: string;
  thumbColor?: string;
  hideThumb?: boolean;
  /** Invisible touch-only overlay: hides the track/bar/thumb/text in live mode
   * while keeping the drag interaction — e.g. laid over a Linear Gauge to give
   * it a touch area. In the editor it still shows a faint outline. */
  sliderTouchOnly?: boolean;
  showName?: boolean;
  showValue?: boolean;

  // Data Source properties for Entity Value
  valueAttributePath?: string;
  transforms?: TransformConfig[];

  // Icon Widget Specific
  iconSourceType?: 'lucide' | 'emoji';
  emojiCharacter?: string;
  iconName?: string;
  iconColor?: string;
  iconFillColor?: string;
  iconSize?: number;

  artworkBackgroundEnabled?: boolean;
  showControls?: boolean;
  showProgressBar?: boolean;
  showVolumeControl?: boolean;
  /** Media player: hide artwork / track text for a controls-only widget. */
  showMediaArtwork?: boolean;
  showMediaInfo?: boolean;
  artworkSize?: number;
  mediaTitleFontSize?: number;
  mediaTitleFontFamily?: string;
  mediaTitleFontWeight?: string;
  mediaArtistFontSize?: number;
  mediaArtistFontFamily?: string;
  mediaArtistFontWeight?: string;
  mediaAlbumFontSize?: number;
  mediaAlbumFontFamily?: string;
  mediaAlbumFontWeight?: string;
  mediaStateFontSize?: number;
  mediaStateFontFamily?: string;
  mediaStateFontWeight?: string;
  mediaTitleColor?: string;
  mediaArtistColor?: string;
  mediaAlbumColor?: string;
  mediaStateColor?: string;
  /** Visual layout for the media player widget. */
  mediaPlayerStyle?: 'classic' | 'spinning' | 'waveform' | 'fullbleed';
  /** Force the frosted-glass card look (otherwise auto/derived). */
  mediaGlassEnabled?: boolean;
  mediaPlayerType?: 'sonos' | 'other';

  unit?: string;
  segments?: Array<{ color: string; toValue: number }>;
  needleColor?: string;
  valueFontSize?: number;
  unitFontSize?: number;
  unitFontFamily?: string;
  unitFontWeight?: string;
  showMinMaxLabels?: boolean;
  minMaxLabelFontSize?: number;
  minMaxLabelFontFamily?: string;
  minMaxLabelFontWeight?: string;
  outerRadiusPercentage?: number;
  innerRadiusPercentage?: number;

  latitude?: number;
  longitude?: number;
  weatherLocationId?: string;

  // New properties for CurrentAndForecastWeatherWidget
  showDayView?: boolean;
  showForecastView?: boolean;
  forecastViewMode?: 'daily' | 'hourly';
  numberOfForecastHours?: number;
  hourlyTimeFormat?: string; // e.g., 'ha', 'h a', 'HH:mm'
  dayViewIconSize?: number;
  dayViewOffsetX?: number;
  dayViewOffsetY?: number;
  dayViewDescriptionFontSize?: number;
  dayViewDescriptionFontWeight?: string;
  dayViewDescriptionFontFamily?: string;
  dayViewDescriptionColor?: string;
  dayViewCurrentTempFontSize?: number;
  dayViewCurrentTempFontWeight?: string;
  dayViewCurrentTempFontFamily?: string;
  dayViewCurrentTempColor?: string;
  dayViewHighLowFontSize?: number;
  dayViewHighLowFontWeight?: string;
  dayViewHighLowFontFamily?: string;
  dayViewHighLowColor?: string;
  forecastIconSize?: number;
  forecastDayAbbrFontSize?: number;
  forecastDayAbbrFontWeight?: string;
  forecastDayAbbrFontFamily?: string;
  forecastDayAbbrColor?: string;
  forecastHighTempFontSize?: number;
  forecastHighTempFontWeight?: string;
  forecastHighTempFontFamily?: string;
  forecastHighTempColor?: string;
  forecastLowTempFontSize?: number;
  forecastLowTempFontWeight?: string;
  forecastLowTempFontFamily?: string;
  forecastLowTempColor?: string;
  forecastLabelOffsetY?: number;
  forecastTempOffsetY?: number;
  forecastItemGap?: number;


  dayNameFontSize?: number;
  dayNameFontWeight?: string;
  tempFontSize?: number;
  tempFontWeight?: string;
  barHeight?: number;
  temperatureUnit?: 'celsius' | 'fahrenheit' | 'both';
  numberOfDays?: number;
  weatherIconSetId?: string;
  barColorColdSet1?: string;
  barColorHotSet1?: string;
  barColorColdSet2?: string;
  barColorHotSet2?: string;
  colorThresholdTemp?: number;
  showCurrentTempIndicator?: boolean;
  currentTempIndicatorSize?: number;

  timeFormat_showHours?: boolean;
  timeFormat_showMinutes?: boolean;
  timeFormat_showSeconds?: boolean;
  timeFormat_is24Hour?: boolean;
  timeFormat_showAmPm?: boolean;
  timezone?: string;

  dateFormatString?: string;

  showDescription?: boolean;
  descriptionFontFamily?: string;
  descriptionFontSize?: number;
  descriptionFontWeight?: string;
  descriptionTextColor?: string;
  forecastDayOffset?: number; // 0 for current, 1 for tomorrow, etc.
  showHighTemp?: boolean;
  showLowTemp?: boolean;
  showApparentTemp?: boolean;
  showPrecipitation?: boolean;
  showWind?: boolean;
  showDataPointIcons?: boolean;

  sunPathColor?: string;
  moonPathColor?: string;
  horizonColor?: string;
  sunriseIconColor?: string;
  sunsetIconColor?: string;
  timeTextColor?: string;
  fullArcFill?: boolean;
  arcStrokeWidth?: number;

  onStateColor?: string;
  expandedHeight?: number;
  autoCloseDelay?: number;
  lightMatchColor?: boolean;
  showBackgroundGlow?: boolean;
  nameFontFamily?: string;
  nameFontSize?: number;
  nameFontWeight?: string;
  nameTextAlign?: 'left' | 'center' | 'right';
  roomFontFamily?: string;
  roomFontSize?: number;
  roomFontWeight?: string;
  roomTextAlign?: 'left' | 'center' | 'right';
  onStateTextColor?: string;
  offStateTextColor?: string;

  defaultMuted?: boolean;
  selectedVideoDeviceId?: string;
  selectedVideoDeviceLabel?: string;
  selectedAudioDeviceId?: string;

  // WebRTC Widget Specific
  manualStreamUrl?: string;
  videoFit?: 'cover' | 'contain' | 'fill' | 'scale-down' | 'none';

  // Color Picker Widget Specific
  colorPickerLayout?: 'grid' | 'circle' | 'diamond';
  colorPickerDotSize?: number;
  colorPickerGap?: number;
  colorPickerColumns?: number;
  colorPickerRows?: number;
  colorPickerEnableColors?: boolean;
  colorPickerEnableColorTemp?: boolean;
  colorPickerColors?: string[];
  colorPickerColorTemps?: number[]; // Kelvin values like [2700, 3000, 4000, 5000, 6500]
  colorPickerPreset?: 'rainbow' | 'warm' | 'cool' | 'vivid' | 'pastel' | 'custom';
  colorPickerColorCount?: number; // Number of colors to generate (1-360)

  // Thermostat Widget Specific
  mainTempFontSize?: number;
  mainTempFontWeight?: string;
  targetTempFontSize?: number;
  targetTempFontWeight?: string;
  statusFontSize?: number;
  statusFontWeight?: string;
  controlIconSize?: number;
  showFanModeControl?: boolean;
  showPresetModeControl?: boolean;
  offColor?: string;
  idleColor?: string;
  heatColor?: string;
  coolColor?: string;
  fanOnlyColor?: string;
  otherModeColor?: string;

  // Round Thermostat Specific
  dialBackgroundColor?: string;
  dialBorderColor?: string;
  tickColor?: string;
  activeTickColor?: string;
  setpointColor?: string;
  presetIconColor?: string;

  // Radial Progress Widget
  progressColor?: string;
  // trackColor is already defined for slider
  useSegmentGradient?: boolean;
  radialDecimalPlaces?: number;
  centerTextFontSize?: number;
  centerTextFontFamily?: string;
  centerTextFontWeight?: string;
  centerTextColor?: string;
  unitText?: string;
  unitTextFontSize?: number;
  unitTextFontFamily?: string;
  unitTextFontWeight?: string;
  unitTextColor?: string;
  strokeWidthPercentage?: number;
  labelOffsetPercentageY?: number;
  labelOffsetPercentageX?: number;

  // Multi-Line Chart / HA History Line Chart
  entityConfigs?: Array<{
    entityId?: string;
    attribute?: string;
    color?: string;
    name?: string;
    areaColor1?: string;
    areaColor2?: string;
    areaOpacity?: number;
    labelX?: number; // 0-100%
    labelY?: number; // 0-100%
    labelFontSize?: number;
    labelFontFamily?: string;
    labelFontWeight?: string;
    valueFontSize?: number;
    valueFontFamily?: string;
    valueFontWeight?: string;
    labelAlignment?: 'left' | 'center' | 'right';
    showLabel?: boolean;
    // Animation Props
    showDot?: boolean;
    dotColor?: string;
    dotSize?: number;
    dotSpeed?: number; // seconds
    showScan?: boolean;
    scanSpeed?: number; // seconds
    // Current Dot Props (Head)
    showCurrentDot?: boolean;
    currentDotColor?: string;
    currentDotSize?: number;
    pulseCurrentDot?: boolean;
    // Series-specific Graph Options
    timeRangeHours?: number;
    strokeWidth?: number;
    smoothingPeriodMinutes?: number;
    curveType?: 'linear' | 'monotone' | 'step';
    animateValue?: boolean;
    valueColorIncreasing?: string;
    valueColorDecreasing?: string;
  }>;
  timeRangeHours?: number;
  chartStrokeWidth?: number;
  showLegend?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGrid?: boolean;
  xAxisTickFormat?: string;
  yAxisLabel?: string;
  yAxisDomain?: [number | 'auto', number | 'auto'];
  noAttributes?: boolean;
  significantChangesOnly?: boolean;
  chartDisplayType?: 'line' | 'area';
  chartLineType?: 'linear' | 'monotone' | 'step';
  chartAreaColor1?: string;
  chartAreaColor2?: string;
  chartAreaOpacity?: number;
  smoothingPeriodMinutes?: number;

  // Button widget face and label. All optional: a widget without them renders
  // exactly as before (text face, custom/friendly-name label).
  /** What fills the button: its text (default) or a live picture from an entity. */
  buttonFace?: 'text' | 'image';
  /** Entity whose picture is the face — an HA `image.` entity (e.g. a Bitfocus
   * Companion button face, which redraws live), or anything with entity_picture. */
  buttonImageEntityId?: string;
  buttonImageFit?: 'contain' | 'cover';
  /** Draw the label over the image as well (off: the picture carries the text). */
  buttonImageShowText?: boolean;
  /** Outline around an image face, so a dark picture on a dark dashboard still reads as a button. Off by default. */
  buttonImageBorderEnabled?: boolean;
  buttonImageBorderColor?: string;
  buttonImageBorderWidth?: number;
  /** Where the label comes from: the Button Text box (default) or an entity attribute. */
  buttonTextSource?: 'custom' | 'attribute';
  buttonTextEntityId?: string;
  buttonTextAttributePath?: string;

  // Action properties - Single action (used by Button, Image, etc.)
  buttonActionType?: 'serviceCall' | 'navigateToDashboard' | 'toggleWidgetProperties' | 'goToPage' | 'toggleWidgetVisibility' | 'flipWidget' | 'startCountdown' | 'multiAction' | 'stepValue';
  /** stepValue (see VisualBoxAction): raise or lower an entity's number. */
  stepEntityId?: string;
  stepAttributePath?: string;
  stepAmount?: number;
  stepMin?: number;
  stepMax?: number;
  /** Latching buttons cycle through states on tap instead of firing one action. */
  buttonMode?: 'momentary' | 'latch';
  /** Optional HA sync: the active state follows this entity/attribute via the
   * states' matchValue fields (taps still advance + run actions). */
  buttonLatchEntityId?: string;
  buttonLatchAttributePath?: string;
  buttonLatchStateConfigs?: Array<{
    id: string;
    label?: string;          // editor name ("On", "Speed 2")
    buttonText?: string;     // shown while this state is active
    backgroundColor?: string;
    textColor?: string;
    /** Entity value that makes this state active (with buttonLatchEntityId). */
    matchValue?: string;
    actions?: VisualBoxAction[]; // run when ENTERING this state
  }>;
  /** multiAction: ordered steps (any action kind + wait pauses) run on tap. */
  widgetActions?: VisualBoxAction[];
  /** Toggle slider: action sequences fired when the switch is flicked on/off
   * (run alongside the entity toggle itself). */
  toggleOnActions?: VisualBoxAction[];
  toggleOffActions?: VisualBoxAction[];
  /** goToPage action target: 1-based page number, or relative next/prev. */
  targetPage?: number | 'next' | 'prev';
  targetDashboardId?: string;
  navigateToFullScreen?: boolean;
  serviceDomain?: string;
  serviceName?: string;
  serviceTargetEntityId?: string;
  serviceData?: string;
  actionToggleTargets?: ActionToggleTarget[]; // used by button, image, visual box
  actionToggleType?: 'manual' | 'swap'; // used by button, image, visual box
  // toggleWidgetVisibility action: show/hide/toggle another widget by id, with
  // an optional auto-hide countdown after it becomes visible.
  visibilityTargetWidgetId?: string;
  visibilityMode?: 'toggle' | 'show' | 'hide';
  visibilityAutoHideSeconds?: number;
  // flipWidget action: trigger a target Flip widget to advance, optionally
  // flipping back to its first view after N seconds.
  flipTargetWidgetId?: string;
  flipBackSeconds?: number;
  /** Where the flip goes: next (default), prev, or a specific 0-based view index. */
  flipTargetView?: number | 'next' | 'prev';

  /** When true, this widget is hidden on the live dashboard until an action
   * reveals it (still visible in the editor). Pairs with toggleWidgetVisibility. */
  startHidden?: boolean;

  // Weather widgets: data source. 'dashable' = Dashable's internet lookup
  // (locations from user settings / manual lat+lon — NOT available in the HA
  // panel). 'ha' = a Home Assistant weather entity via weather.get_forecasts,
  // which renders identically in the app and the panel.
  weatherSource?: 'dashable' | 'ha';
  weatherEntityId?: string;
  /** Embedded copy of the selected custom icon set (id/baseUrl/mappings), so
   * the HA panel — which has no access to Dashable user settings — can render
   * it. Stamped whenever weatherIconSetId is chosen in the editor. */
  weatherIconSetData?: import('./weather').WeatherIconSet;

  // ── Animated Weather (animated-weather-widget) ───────────────────────────
  // Reuses weatherSource / weatherEntityId / haConnectionId / temperatureUnit
  // above. Defaults live in src/lib/animatedWeather/config.ts, shared with the
  // properties panel so the two cannot disagree about what a default is.

  /** Per-readout visibility. Unset keys take the opinionated default. */
  aniWeatherShow?: Partial<Record<string, boolean>>;
  /**
   * PER-METRIC ENTITY OVERRIDES — new capability in Dashable. Each readout
   * (temperature, feelsLike, humidity, wind, gusts, pressure, uv, sunrise,
   * sunset) may be pointed at an entity of its own, falling back to the weather
   * entity when unset. Keyed by MetricKey. An unavailable or wrong-unit
   * override DROPS that readout rather than silently reverting to the forecast
   * — see src/lib/animatedWeather/metrics.ts for why.
   */
  aniWeatherOverrides?: Partial<Record<string, { entityId?: string; attribute?: string }>>;
  /** The sun entity the sky's time of day comes from; defaults to sun.sun. */
  aniWeatherSunEntityId?: string;
  /** 'auto' honours prefers-reduced-motion; 'always' overrides it; 'off' is still. */
  aniWeatherMotion?: 'auto' | 'always' | 'off';
  /** 0–2 multiplier on particle density; 1 is the authored look. */
  aniWeatherIntensity?: number;
  /**
   * The sky's register: colourful, muted, dark or light.
   *
   * Every one of them still shifts with the time of day — a palette is a
   * transform applied after the dawn/dusk/night derivation, not a second set
   * of skies. `light` carries dark text; see SKY_PALETTES.
   */
  aniWeatherPalette?: 'vivid' | 'soft' | 'dark' | 'light';
  /**
   * Chosen sky colours, by weather group, as `#rgb` or `#rrggbb`.
   *
   * Seven keys — `sunny`, `cloudy`, `rainy`, `stormy`, `snowy`, `windy`,
   * `clearNight` — each covering several of the fifteen conditions; see
   * SKY_FAMILIES. The chosen colour becomes that sky's middle, the other two
   * stops keep their authored relationship to it, and the time-of-day
   * derivation then runs on top, so a recoloured sky still moves with the sun.
   *
   * A colour here REPLACES the palette for its own group rather than being
   * remapped into the palette's lightness band. Bill's call: the band would be
   * the widget overruling the colour he picked.
   *
   * ANYTHING UNPARSEABLE IS IGNORED, including the shared ColorPicker's
   * `hsl(var(--primary))` and `transparent` presets. A theme token cannot be
   * measured, and the properties panel prints a contrast number for every
   * choice, so a colour that cannot be measured is one the sky will not use.
   */
  aniWeatherSkyColors?: Partial<Record<string, string>>;
  /**
   * The sun disc's colour. Still warms toward the horizon — the warm shift is
   * applied as a ratio of whatever colour is chosen.
   *
   * This one feeds the contrast sweep: `sunPaint` is what the readability
   * derivation composites under the readouts, so a white-hot sun shows up in
   * the number the panel prints rather than only on the wall.
   */
  aniWeatherSunColor?: string;
  /** Rain and sleet streaks. Defaults to PARTICLE_COLORS.rain. */
  aniWeatherRainColor?: string;
  /** Flakes and the drift they settle into. Defaults to PARTICLE_COLORS.snow. */
  aniWeatherSnowColor?: string;
  /**
   * The rolling fog bands. Defaults to SKY_FOG_COLOR.
   *
   * PART OF THE MEASURED READABILITY GUARANTEE, as of POT-3328. It travels in
   * the sky appearance rather than with the rain and the snow, because the fog
   * is a wide wash over the readouts rather than specks: `sampleSkyAt`
   * composites it, so this colour moves the number the panel prints. The alpha
   * it is drawn at is the widget's, not the user's — see SKY_FOG_ALPHA.
   */
  aniWeatherFogColor?: string;
  /**
   * Let rain, snow and leaves fall past the bottom edge of the widget.
   *
   * A NEW widget is created with this on (ANIMATED_WEATHER_NEW_WIDGET) — Bill
   * asked for the drops below the card, and the reference card does the same.
   * The cost is real and accepted: a Dashable widget is a box on a shared
   * canvas, so a widget that paints outside itself paints over whatever is
   * beneath it in `zIndex` order, for up to 120px. Clicks still pass through.
   *
   * UNSET IS OFF, not "take the default". `animatedWeatherSpill` is the one
   * place that decision lives and says why: until POT-3327 the panel stored
   * `undefined` for "off", so reading unset as the default would have turned
   * spill back on under anyone who had deliberately turned it off.
   */
  aniWeatherSpill?: boolean;
  /** Seconds for the sky's cross-fade when the condition or the phase changes. */
  aniWeatherDissolveSec?: number;
  /** Force a sky for a demo dashboard or while styling. 'auto' = the weather. */
  aniWeatherForceCondition?: string;
  /** Force a time of day. 'auto' = from the sun entity. */
  aniWeatherForcePhase?: 'auto' | 'dawn' | 'day' | 'dusk' | 'night';
  aniWeatherWindUnit?: 'kmh' | 'mph' | 'ms' | 'kn';
  aniWeatherPressureUnit?: 'hPa' | 'inHg' | 'mmHg' | 'kPa';
  aniWeatherClock24?: boolean;
  /** IANA zone for sunrise/sunset, so a tablet abroad shows the house's times. */
  aniWeatherTimeZone?: string;
  aniWeatherDecimals?: 0 | 1;
  aniWeatherHideChipLabels?: boolean;
  /** Overrides the condition text (HA's own state, humanised, otherwise). */
  aniWeatherConditionLabel?: string;
  aniWeatherFontFamily?: string;
  /** The AI weather note. Off by default: every note is a metered AI call. */
  aniWeatherNoteEnabled?: boolean;
  aniWeatherNoteVoice?: 'calm' | 'friendly' | 'dry' | 'snarky';
  /** A calendar entity whose event TIMES — never its text — feed the note. */
  aniWeatherNoteCalendarEntityId?: string;
  /** Model override for the note; the route's env default otherwise. */
  aniWeatherNoteModel?: string;
  /** Shared cache scope, so every screen of one dashboard bills one note. */
  aniWeatherNoteScopeId?: string;
  /** Draw the sun / moon disc in the sky. Default true. */
  aniWeatherShowCelestial?: boolean;
  /**
   * A `sensor.moon_phase` entity. Optional: the phase is computed from the date
   * when this is unset, so an install without the Moon integration still gets
   * the right crescent.
   */
  aniWeatherMoonEntityId?: string;
  /** Which unit leads when `temperatureUnit` is 'both'. Default 'cf'. */
  aniWeatherDualOrder?: 'cf' | 'fc';

  // Depth effect (visionOS-style): carve the widget into the canvas or lift it
  // above. Rendered by WidgetDepthLayer as companion layers around any widget.
  depthEffect?: 'none' | 'recessed' | 'raised';
  /** 0–100 strength of the shadows/highlights (default 50). */
  depthIntensity?: number;
  /** Recessed only: bezel wall thickness in px (default 10). */
  depthBezel?: number;
  /** Recessed only: bezel color; defaults to the widget's background color
   * (color-matched walls), falling back to translucent shading. */
  depthFrameColor?: string;

  // Action properties - Multi action (Visual Box)
  visualBoxActions?: VisualBoxAction[];
  visualBoxShape?: 'rectangle' | 'hexagon' | 'octagon' | 'triangle' | 'circle' | 'star' | 'heart' | 'message' | 'cross';
  /** Edge fade: the box dissolves into the canvas instead of ending at a hard edge (src/lib/edgeFade). */
  edgeFade?: import('@/lib/edgeFade').EdgeFadeConfig | null;

  // Light Source widget — a glow drawn with gradients that can follow a light
  // entity and spill onto neighbouring widgets. Geometry in src/lib/lightSource.ts;
  // every field is optional and falls back to LIGHT_SOURCE_DEFAULTS.
  lightType?: import('@/lib/lightSource').LightSourceType;
  lightColor?: string;
  /** Wear the bound entity's live colour (rgb/hs/colour temperature) when on. */
  lightFollowEntityColor?: boolean;
  /** 0–100 */
  lightBrightness?: number;
  /** Scale brightness by the bound entity's `brightness` attribute. */
  lightFollowEntityBrightness?: boolean;
  /** Spot only: cone width in degrees, 5–360. */
  lightBeamAngle?: number;
  /** 0 = hard-edged, 100 = very soft. */
  lightFocus?: number;
  /** 0–100 → reach of 0.5× to 3× the box's larger side. */
  lightThrow?: number;
  lightOrigin?: import('@/lib/lightSource').LightOrigin;
  /** Let the glow extend past the widget box. */
  lightSpill?: boolean;
  /** Render nothing behind the edge the origin sits on. Defaults on for spot and bar, off for point. */
  lightClipBehind?: boolean;
  /** Hide the top of the light, as percent of the box height (0–90). */
  lightCropTop?: number;
  lightBlend?: import('@/lib/lightSource').LightBlendMode;
  lightReflection?: boolean;
  /** Floor line as percent of the box height: 100 = bottom edge, up to 300 = two box-heights below. */
  lightReflectionFloor?: number;
  /** 0–100 */
  lightReflectionStrength?: number;
  /** How far below the floor the reflection fades out, as percent of the reach. */
  lightReflectionLength?: number;
  /** Screen only: paint the lit panel itself, not only its spill. Default on. */
  lightScreenFace?: boolean;
  lightFlicker?: import('@/lib/lightSource').LightFlicker;
  /** 0–100 */
  lightFlickerSpeed?: number;
  /** 0–100: how strong the flicker is; 100 is the full preset. */
  lightFlickerAmount?: number;
  /** Scene changes: the glow cuts and drifts between the colour and lightSceneColor, like a television. */
  lightSceneChange?: boolean;
  lightSceneColor?: string;
  /** 0–100 */
  lightSceneSpeed?: number;
  /** What shows when the bound entity is off. */
  lightOffMode?: import('@/lib/lightSource').LightOffMode;
  /** `dim` mode: brightness while off, as percent of the on brightness. */
  lightOffDim?: number;
  /** Fade on on/off and brightness changes, in ms. */
  lightFadeMs?: number;

  // Collection widget (see CollectionConfig)
  collectionConfig?: CollectionConfig;

  // Curator widget (see CuratorConfig). Headline text uses fontFamily /
  // fontSize / fontWeight / textColor; the rest has its own keys so the
  // fonts library picks them up (any key ending in fontFamily).
  curatorConfig?: CuratorConfig;
  curatorSummaryFontFamily?: string;
  curatorSummaryFontSize?: number;
  curatorSummaryFontWeight?: string;
  curatorSummaryColor?: string;
  curatorMetaFontFamily?: string;
  curatorMetaFontSize?: number;
  curatorMetaFontWeight?: string;
  curatorMetaColor?: string;
  curatorTitleFontFamily?: string;
  curatorTitleFontSize?: number;
  curatorTitleFontWeight?: string;
  curatorTitleColor?: string;

  // Multi-View Config
  views?: WidgetView[];
  currentViewIndex?: number; // Persisted state of which view is active

  // Legacy Flip Widget Specific (Deprecated but kept for migration)
  flipBackChildWidgetIds?: string[];
  flipState?: 'front' | 'back'; // Preview state
  flipTrigger?: 'click' | 'manual';
  flipAutoReturn?: boolean;
  flipAutoReturnDelay?: number;
  flipBackWidth?: number;
  flipBackHeight?: number;
  enableFlipResizing?: boolean;
  flipAnimationType?: 'standard' | 'infinite-flip' | 'flip-horizontal' | 'flip-vertical' | 'fade' | 'slide' | 'cube' | 'elastic-snap' | 'glitch' | 'push-slide'; // Added new types
  flipDirection?: 'right' | 'left' | 'up' | 'down';
  flipClipOverflow?: boolean;
  flipHideBackfaces?: boolean;
  flipOpacity?: number; // 0-100
  flipAutoFlip?: boolean;
  flipAutoFlipDelay?: number; // seconds
  flipEndBehavior?: 'loop' | 'reverse' | 'continuous'; // loop (rewind), reverse (ping-pong), continuous (infinite deck)
  flipActiveViewEntityId?: string;
  flipAutoPlayPauseOnInteraction?: boolean;
  flipAutoPlayPauseDuration?: number; // seconds

  // Label Visual Box Specific
  labelVisualBoxSelectedLabels?: string[]; // IDs of selected labels
  labelVisualBoxItemWidth?: number;
  labelVisualBoxItemHeight?: number;
  labelVisualBoxItemWidthOn?: number; // Optional width when active
  labelVisualBoxItemHeightOn?: number; // Optional height when active
  labelVisualBoxItemWidthOff?: number; // Optional width when inactive
  labelVisualBoxItemHeightOff?: number; // Optional height when inactive
  labelVisualBoxGap?: number;

  labelVisualBoxShowName?: boolean;
  labelVisualBoxNameHideOn?: boolean;
  labelVisualBoxNameHideOff?: boolean;
  labelVisualBoxNameFontSize?: number;
  labelVisualBoxNameFontFamily?: string;
  labelVisualBoxNameFontWeight?: string;
  labelVisualBoxNameTextAlign?: 'left' | 'center' | 'right';
  labelVisualBoxNameColor?: string;
  labelVisualBoxNameOnColor?: string;
  labelVisualBoxNameOffColor?: string;
  labelVisualBoxNameZIndex?: number;
  labelVisualBoxNameWrap?: boolean;
  labelVisualBoxNameMaxLines?: number;

  labelVisualBoxShowState?: boolean;
  labelVisualBoxStateHideOn?: boolean;
  labelVisualBoxStateHideOff?: boolean;
  labelVisualBoxStateFontSize?: number;
  labelVisualBoxStateFontFamily?: string;
  labelVisualBoxStateFontWeight?: string;
  labelVisualBoxStateTextAlign?: 'left' | 'center' | 'right';
  labelVisualBoxStateColor?: string;
  labelVisualBoxStateOnColor?: string;
  labelVisualBoxStateOffColor?: string;
  labelVisualBoxStateZIndex?: number;
  labelVisualBoxStateWrap?: boolean;
  labelVisualBoxStateMaxLines?: number;

  labelVisualBoxShowIcon?: boolean;
  labelVisualBoxIconHideOn?: boolean;
  labelVisualBoxIconHideOff?: boolean;
  labelVisualBoxIconHideDefault?: boolean;
  labelVisualBoxIconSize?: number;

  // Item Level Visibility
  labelVisualBoxItemHideOn?: boolean;
  labelVisualBoxItemHideOff?: boolean;
  labelVisualBoxItemHideDefault?: boolean;
  labelVisualBoxItemAutoWidthDefault?: boolean;
  labelVisualBoxItemAutoWidthOn?: boolean;
  labelVisualBoxItemAutoWidthOff?: boolean;

  labelVisualBoxNameHideDefault?: boolean;
  labelVisualBoxStateHideDefault?: boolean;
  labelVisualBoxIconColor?: string;
  labelVisualBoxIconZIndex?: number;

  // Smart Group (Repeater) Config
  smartGroupConfig?: {
    source: {
      labels?: string[];
      areas?: string[];
      domains?: string[];
      includeEntities?: string[];
      excludeEntities?: string[];
    };
    templateWidgetId?: string; // The widget ID to use as a template
    templateConfig?: Partial<WidgetConfig>; // The captured config of the template
    /** Multi-widget template (a group composition). Ids are template-internal;
     *  instancing remaps them per matched entity, rebinding every widget that
     *  carries an entityId. Takes precedence over templateConfig when set. */
    templateWidgets?: WidgetConfig[];
    /** Only show entities whose state/attribute passes this test — the list
     * grows and shrinks live (e.g. batteries below 60%). */
    valueFilter?: {
      attributePath?: string; // 'state' (default) or 'attributes.x'
      operator: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'includes' | 'not_includes';
      value?: string;
    };
    /** Live ordering — numeric-aware when values parse as numbers. */
    sort?: {
      by: 'state' | 'name' | 'entityId';
      attributePath?: string; // used when by === 'state' to sort by an attribute instead
      direction?: 'asc' | 'desc';
    };
    layout?: {
      type: 'grid' | 'list' | 'flex';
      direction?: 'row' | 'column';
      wrap?: boolean;
      gap?: number;
      itemWidth?: number; // Fixed width per item
      itemHeight?: number; // Fixed height per item
      justifyContent?: 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around';
      alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
    };
  };

  buttonText?: string;
  buttonStyle?: 'default' | 'frutiger' | 'lifted' | 'minimal' | 'outline' | 'pill' | 'glass' | 'neumorphic' | 'retro' | 'cyberpunk' | 'ios' | 'neon' | 'gradient-flow';
  conditionalStylingEnabled?: boolean;
  conditionalStylingConfigs?: ConditionConfig[];
  /** Colours that follow an entity (see src/lib/colorBindings): a team's colour as the background, and so on. */
  colorBindings?: ColorBinding[];
  // Frutiger button style
  frutigerTopColor?: string;
  frutigerBottomColor?: string;
  frutigerInnerTopColor?: string;
  frutigerInnerBottomColor?: string;
  frutigerTextShadowColor?: string;
  // Lifted button style
  liftedInnerColor?: string;
  liftedOuterColor?: string;
  liftedGlowInnerColor?: string;
  liftedGlowOuterColor?: string;
  liftedTextShadowColor?: string;

  // Countdown Widget Specific
  // --- Energy flow widget ---
  /** Grid power: single entity (+import / -export) or an import/export pair. */
  energyGridPowerEntity?: string;
  energyGridImportEntity?: string;
  energyGridExportEntity?: string;
  energyGridInvert?: boolean;
  energySolarPowerEntity?: string;
  /** Battery power (+discharge / -charge by default; invert if flipped). */
  energyBatteryPowerEntity?: string;
  energyBatteryInvert?: boolean;
  energyBatterySocEntity?: string;
  /** Optional measured home load; otherwise computed from the other flows. */
  energyHomePowerEntity?: string;
  /** Daily totals strip (all optional). */
  energySolarTodayEntity?: string;
  energyImportTodayEntity?: string;
  energyExportTodayEntity?: string;
  energyCostTodayEntity?: string;
  energyCurrencySymbol?: string;
  energyShowTotals?: boolean;
  /** Node colors. */
  energySolarColor?: string;
  energyGridColor?: string;
  energyBatteryColor?: string;
  energyHomeColor?: string;
  /** 0-100 animation speed scale (50 = baseline). */
  energyFlowSpeed?: number;
  /** Your system's max power in kW (default 10) — flow speed maps to the
   * fraction of this, so pulses are meaningful relative to YOUR home. */
  energyMaxPowerKw?: number;
  energyShowLabels?: boolean;

  // --- Entity Value sparkline ---
  sparklineEnabled?: boolean;
  sparklineHours?: number;   // default 24
  sparklineColor?: string;   // default: the widget's text color
  /** Hide the value text — the widget IS the sparkline (pair with a separate
   * Entity Value elsewhere for the number). */
  sparklineOnly?: boolean;
  /** Height as % of the widget (default 38; sparklineOnly defaults to 100). */
  sparklineHeightPct?: number;

  // --- To-do list widget ---
  todoShowCompleted?: boolean;   // default true
  todoAllowAdd?: boolean;        // default true
  todoShowClearCompleted?: boolean; // default true
  todoAccentColor?: string;
  /** 'chalk' = hand-drawn box + wavy cross-out; 'none' = tap the text to cross it out. */
  todoCheckStyle?: 'circle' | 'square' | 'chalk' | 'none';

  // --- Keypad widget ---
  /** 'unlock' checks a local code and runs keypadSuccessActions; 'alarm'
   * drives an alarm_control_panel entity (arm/disarm with the entered code). */
  keypadMode?: 'unlock' | 'alarm';
  /** Unlock mode: accepted code(s), comma-separated. Stored in the dashboard
   * config — convenience lock for kiosks, not high security. */
  keypadCode?: string;
  keypadSuccessActions?: VisualBoxAction[];
  /** Alarm mode: show the entity's state line above the dots (default true). */
  keypadShowState?: boolean;
  /** 'auto' unlocks the moment the code matches (and fails once the entry
   * exceeds the longest code); 'enter' requires the ✓ key — type any length,
   * evaluated only on submit. */
  keypadSubmitMode?: 'auto' | 'enter';
  /** Unlock mode: wrong attempts before a temporary lockout (0/unset = off). */
  keypadMaxAttempts?: number;
  keypadLockoutSeconds?: number; // default 30
  keypadPromptText?: string;     // default "Enter code"
  keypadErrorText?: string;      // default "Wrong code"
  keypadMessageSize?: number;    // px, default 11
  keypadButtonShape?: 'circle' | 'rounded';
  keypadButtonStyle?: 'flat' | 'lifted';
  keypadButtonColor?: string;
  keypadButtonTextColor?: string;
  keypadAccentColor?: string;

  // --- Select (dropdown) widget ---
  /** Show the entity's friendly name above the dropdown. */
  selectShowLabel?: boolean;
  /** What to choose on the entity: a select's option, a thermostat's mode or preset, a player's source. 'auto' picks by the kind of entity. */
  selectKind?: 'auto' | 'option' | 'hvac_mode' | 'preset_mode' | 'fan_mode' | 'swing_mode' | 'source' | 'sound_mode' | 'effect' | 'mode' | 'operation_mode' | 'fan_speed';
  /** Words above the dropdown in place of the entity's name. */
  selectLabel?: string;

  // --- Entity table widget ---
  /** Explicit rows (wins over filters when non-empty). */
  tableEntityIds?: string[];
  /** Comma-separated domains, e.g. "sensor,binary_sensor". */
  tableDomainFilter?: string;
  /** Substring match on friendly name or entity id. */
  tableNameFilter?: string;
  tableColumns?: Array<{
    id: string;
    kind: 'name' | 'state' | 'attribute' | 'lastChanged' | 'dot';
    attributePath?: string; // kind 'attribute'
    label?: string;         // header text override
    align?: 'left' | 'center' | 'right';
    width?: number;         // px; unset = flexible
    /** Display transform for the cell text (dates prettified, casing, rounding). */
    transform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize' | 'date' | 'time' | 'datetime' | 'relative' | 'round0' | 'round1' | 'round2';
    /** Per-column typography overrides — unset fields fall back to the widget font. */
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: string;
    textColor?: string;
  }>;
  tableSortBy?: 'name' | 'state' | 'lastChanged';
  tableSortDir?: 'asc' | 'desc';
  tableShowHeader?: boolean;
  tableZebra?: boolean;
  tableRowPaddingY?: number;
  tableMaxRows?: number;
  tableShowUnit?: boolean;
  tableRowAction?: 'none' | 'toggle';
  /** On-widget scroll buttons for touch panels. 'full' adds to-top/to-bottom. */
  tableScrollButtons?: 'none' | 'updown' | 'full';
  tableScrollButtonPosition?: 'right' | 'left';
  /** Row coloring: every matching condition applies (later wins), evaluated
   * against each row's own entity. */
  tableRowConditions?: Array<{
    id: string;
    attributePath?: string;
    operator?: ConditionOperator;
    value?: string;
    textColor?: string;
    backgroundColor?: string;
  }>;

  // Countdown (see src/lib/countdown). `countdownDataSourceType`/`countdownMode`
  // are the pre-rewrite fields and are still read when the new ones are unset.
  /** @deprecated read-time migrated into countdownSource */
  countdownDataSourceType?: 'manual' | 'entity' | 'triggered';
  /** manual: a fixed moment; entity: a moment from the entity (+ offset); entity-duration: the value is already a remaining time; triggered: a Start a Countdown action. */
  countdownSource?: 'manual' | 'entity' | 'entity-duration' | 'triggered';
  /** down: remaining time to the moment; up: time elapsed since it. */
  countdownDirection?: 'down' | 'up';
  /** Added to the entity's moment: "turns off 5 minutes after it changed" = last_changed + 300. */
  countdownOffsetSeconds?: number;
  /** Entity sources: only run while the entity's state equals this (e.g. "on", "active"); idle otherwise. */
  countdownActiveState?: string;
  /** units: "1 days 02 hours …" built from countdownUnits; clock: 1:02:03; compact: "1d 2h". */
  countdownDisplayStyle?: 'units' | 'clock' | 'compact';
  /** clock: show an hours part even when zero (default true). */
  countdownClockShowHours?: boolean;
  /** compact: how many parts (default 2). */
  countdownCompactMaxParts?: number;
  /** entity-duration: count down locally between Home Assistant updates (default true). */
  countdownTickBetweenUpdates?: boolean;
  /** entity-duration: how a bare number or H:MM is read (default: entity unit, else seconds). */
  countdownSourceUnit?: import('@/lib/timeValue').TimeSourceUnit;
  /** Shown while idle in view mode (default: nothing). */
  countdownIdleText?: string;
  /** Triggered countdowns: hide the widget again ~3s after reaching zero (default true). */
  countdownTriggeredAutoHide?: boolean;
  /** Show nothing at completion (no message). */
  countdownCompletionBlank?: boolean;
  /** startCountdown action (single-action form): target countdown widget + duration. */
  countdownTargetWidgetId?: string;
  countdownDurationSeconds?: number;
  countdownTarget?: string; // ISO string for the target date/time
  /** @deprecated read-time migrated into countdownDirection */
  countdownMode?: 'countdown' | 'countup';
  countdownUnits?: Array<'years' | 'months' | 'days' | 'hours' | 'minutes' | 'seconds' | 'milliseconds'>; // Units to display
  yearsSuffix?: string;
  yearsWidth?: number;
  monthsSuffix?: string;
  monthsWidth?: number;
  daysSuffix?: string;
  daysWidth?: number;
  hoursSuffix?: string;
  hoursWidth?: number;
  minutesSuffix?: string;
  minutesWidth?: number;
  secondsSuffix?: string;
  secondsWidth?: number;
  millisecondsSuffix?: string;
  millisecondsWidth?: number;
  countdownCompletionMessage?: string; // Message to show on completion
  countdownCompletionAction?: 'none' | 'serviceCall' | 'navigateToDashboard';
  /** Full multi-step completion sequence (same editor as buttons/keypad).
   *  When set, it replaces the legacy single countdownCompletionAction. */
  countdownCompletionActions?: VisualBoxAction[];
  countdownCompletionServiceDomain?: string;
  countdownCompletionServiceName?: string;
  countdownCompletionServiceData?: string; // JSON string
  countdownCompletionTargetDashboardId?: string;

  // Agenda Widget Specific
  calendarEntityId?: string;
  /** Timeline awareness: a "now" divider line at the current time's position
   *  in the list, plus distinct styling for past / in-progress events. */
  agendaShowNowLine?: boolean;
  agendaNowLineColor?: string;        // default #ef4444
  agendaNowLineShowTime?: boolean;    // clock label on the line (default true)
  agendaPastStyle?: 'normal' | 'dim' | 'strike' | 'dimStrike' | 'hide';
  agendaPastOpacity?: number;         // 10–100, for the dim modes (default 45)
  agendaCurrentStyle?: 'normal' | 'tint' | 'outline';
  agendaCurrentColor?: string;        // highlight + dot color (default primary)
  agendaCurrentBadge?: boolean;       // "NOW" pill on the in-progress event
  agendaDaysToFetch?: number;
  agendaRefreshInterval?: number;
  eventTimeFormat?: string;
  allDayEventTimeFormat?: string;
  headerText?: string;
  upcomingEventsText?: string;
  headerTitleColor?: string;
  headerCopyColor?: string;
  planBgColor1?: string;
  planBgColor2?: string;
  planTitleColor?: string;
  planDateColor?: string;
  planTransparentBackground?: boolean;
  planNoBorder?: boolean;
  eventsTitleColor?: string;
  eventTimeColor?: string;
  eventSummaryColor?: string;
  eventHoverBgColor1?: string;
  eventHoverBgColor2?: string;
  eventHoverTextColor?: string;
  activeDotColor?: string;
  inactiveDotColor?: string;
  headerTitleFontSize?: number;
  headerTitleFontWeight?: string;
  headerTitleFontFamily?: string;
  headerCopyFontSize?: number;
  headerCopyFontWeight?: string;
  planTitleFontSize?: number;
  planTitleFontWeight?: string;
  planDateFontSize?: number;
  planDateFontWeight?: string;
  planDateFontFamily?: string;
  eventsTitleFontSize?: number;
  eventsTitleFontWeight?: string;
  eventTimeFontSize?: number;
  eventTimeFontWeight?: string;
  eventTimeFontFamily?: string;
  eventSummaryFontSize?: number;
  eventSummaryFontWeight?: string;
  eventSummaryFontFamily?: string;

  // Analog Clock Widget Specific
  centerDialBackgroundColor?: string;
  // dialBorderColor?: string; // Duplicate of property in Thermostat section
  hourHandColor?: string;
  minuteHandColor?: string;
  secondHandColor?: string;

  // Connection Monitor Widget Specific
  connectionType?: 'ha';
  connectionId?: string;
  connectedColor?: string;
  connectingColor?: string;
  disconnectedColor?: string;

  // Calendar Widget Specific
  showMonth?: boolean;
  showDayHeaders?: boolean;
  monthFontFamily?: string;
  monthFontSize?: number;
  monthFontWeight?: string;
  monthColor?: string;
  dayHeaderFontFamily?: string;
  dayHeaderFontSize?: number;
  dayHeaderFontWeight?: string;
  dayHeaderColor?: string;
  dayNumberFontFamily?: string;
  dayNumberFontSize?: number;
  dayNumberFontWeight?: string;
  dayNumberColor?: string;
  currentDayBackgroundColor?: string;
  currentDayTextColor?: string;

  // Ring Clock Widget Specific
  ringClockDefaultState?: 'on' | 'off';
  ringClockOnTextColor?: string;
  ringClockOnTextShadow?: string;
  ringClockOffTextColor?: string;
  ringClockOffTextShadow?: string;
  ringColor?: string;
  activeRingColor?: string;
  ringClockGlowColor?: string;
  ringClockShowDate?: boolean;
  ringClockDayOfWeekFormat?: string;
  ringClockMonthFormat?: string;
  ringClockDayOfMonthFormat?: string;
  ringClockDayOfWeekFontFamily?: string;
  ringClockDayOfWeekFontSize?: number;
  ringClockDayOfWeekFontWeight?: string;
  ringClockDayOfWeekColor?: string;
  ringClockMonthFontFamily?: string;
  ringClockMonthFontSize?: number;
  ringClockMonthFontWeight?: string;
  ringClockMonthColor?: string;
  ringClockDayOfMonthFontFamily?: string;
  ringClockDayOfMonthFontSize?: number;
  ringClockDayOfMonthFontWeight?: string;
  ringClockDayOfMonthColor?: string;

  // Split Flap Display Specific
  splitFlapCharsPerLine?: number;
  splitFlapNumLines?: number;
  splitFlapFlipSpeed?: number;
  splitFlapCharSet?: 'full' | 'alpha' | 'numeric';
  splitFlapTextColor?: string;
  splitFlapBackgroundColor?: string;
  splitFlapBorderColor?: string;
  splitFlapBorderWidth?: number;

  // Media Preset Widget Specific
  numButtons?: number;
  buttonHeight?: number;
  buttonMaxWidth?: number;
  buttonGap?: number;
  buttonAlignment?: 'left' | 'center' | 'right';
  buttonsPerLine?: number;
  numRows?: number;
  buttonConfigs?: MediaPresetButtonConfig[];
  buttonMasterBorderRadiusTopLeft?: number;
  buttonMasterBorderRadiusTopRight?: number;
  buttonMasterBorderRadiusBottomLeft?: number;
  buttonMasterBorderRadiusBottomRight?: number;

  // Multi-Select Toggle Specific
  multiSelectOrientation?: 'horizontal' | 'vertical';
  multiSelectTrackColor?: string;
  multiSelectThumbColor?: string;
  multiSelectTextColor?: string;
  multiSelectActiveTextColor?: string;
  multiSelectCaseTransform?: 'none' | 'uppercase' | 'lowercase';
  multiSelectThumbShadowColor?: string;
  multiSelectThumbShadowOffsetX?: number;
  multiSelectThumbShadowOffsetY?: number;
  multiSelectThumbShadowBlur?: number;
  multiSelectThumbShadowSpread?: number;
  multiSelectFriendlyNames?: Record<string, string>; // Maps raw option value → friendly display name
  widgetShadowColor?: string;
  widgetShadowOffsetX?: number;
  widgetShadowOffsetY?: number;
  widgetShadowBlur?: number;
  widgetShadowSpread?: number;

  // Vector Drawing Widget
  svgPath?: string;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  pathSmoothing?: boolean;


  // Last known stream res for camera widgets
  lastKnownStreamWidth?: number;
  lastKnownStreamHeight?: number;

  // Historical Ticker Widget
  historyEntityConfigs?: Array<{
    entityId: string;
    attributePath: string;
    name: string;
    stripHtml?: boolean;
    /** Only log changes TO these values (comma-separated, e.g. "on" for
     * motion sensors — skips the noisy return-to-off events). Empty = all. */
    onlyValues?: string;
    /** Text logged instead of the raw value (e.g. "Motion detected"). */
    displayText?: string;
    /** Template combining fields: {state} or {attribute_name} placeholders,
     * e.g. "{media_title} \u2014 {media_artist}". Overrides displayText. */
    displayTemplate?: string;
    // New Feed Name Styling
    feedNameColor?: string;
    feedNameFontFamily?: string;
    feedNameFontSize?: number;
    feedNameFontWeight?: string;
    feedNameBackgroundColor?: string;
  }>;
  historyShowName?: boolean;
  historyShowTimestamp?: boolean;
  /** Feed-mode row styling ('transparent' background turns the pill off). */
  historyItemBackgroundColor?: string;
  historyItemRadius?: number;
  historyItemPaddingX?: number;
  historyItemPaddingY?: number;
  historyFeedItemSpacing?: number;
  historyMaxItems?: number;
  historyMaxAgeMinutes?: number;
  /** 'feed' = multi-item event log: newest slides in at the top, older rows
   * push down and clip at the container edge — an on-screen event history. */
  historyDisplayMode?: 'ticker-left' | 'ticker-right' | 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'feed';
  historyItemDisplayDuration?: number;
  historyItemTransitionDuration?: number;
  historyItemGap?: number;
  historyItemSeparator?: string;
  historyTimestampFormat?: string;
  historyTickerSpeed?: number;

  // Audio Notification Config
  audioConfig?: AudioConfig;

  // Placeholder Widget Conditional Action
  placeholderActions?: PlaceholderAction[];

  // Stage widget: a fixed rect whose occupants are chosen at RENDER time from
  // a roster of member groups by rules + priority. Members' configs are never
  // mutated (unlike the legacy placeholder) — the stage projects them.
  stageMembers?: StageMember[];
  /** 'auto' adapts to the active count (1=full, 2=split, 3=hero+2, 4=grid).
   * 'hero' gives the highest-priority member the big slot at any count.
   * 'custom' uses stageSlots: numbered zones filled in priority order
   * (slot 1 = highest effective priority). */
  stageLayout?: 'auto' | 'hero' | 'single' | 'split-h' | 'split-v' | 'grid' | 'custom';
  /** Custom layout zones (stage-relative px), in fill order: slot 1 first.
   * Alignment controls where a member sits inside its slot when aspect
   * ratios differ (fit mode leaves space). */
  stageSlots?: Array<{
    id: string;
    x: number; y: number; width: number; height: number;
    hAlign?: 'left' | 'center' | 'right';
    vAlign?: 'top' | 'middle' | 'bottom';
    /** Keep this slot's aspect ratio while drag-resizing (set automatically
     * for slots created from a member's dimensions). */
    lockAspect?: boolean;
  }>;
  stageGap?: number;
  stageTransitionMs?: number;
  /** 'fit' letterboxes members (whole widget visible); 'fill' scales to cover
   * the slot for a uniform tiled look (edges may crop). */
  stageMemberFit?: 'fit' | 'fill';

  // Web Snippet Widget
  url?: string;
  preloadUrl?: string;
  refreshIntervalMinutes?: number;
  preloadDelaySeconds?: number;
  proxyType?: 'none' | 'web' | 'media';


  [key: string]: any;
}

export interface DashboardConfig {
  /** Google Fonts the dashboard uses beyond the built-ins, carried with it on
   * export so the HA panel and an importing account can load them.
   * @see src/lib/userFonts.ts */
  fonts?: import('@/lib/userFonts').DashboardFont[];
  id: string;
  name: string;
  width: number | null;
  height: number | null;
  /** Horizontal springboard pages: the logical canvas is width × pageCount and
   * the runtime shows one page at a time, snapping between them via go-to-page
   * actions. Only meaningful on fixed-size dashboards. Default 1. */
  pageCount?: number | null;
  widgets: WidgetConfig[];
  dashboardBackgroundColor?: string | null;
  enableFloatingDotsEffect?: boolean;
  enableModernGradientEffect?: boolean;
  enableAnimatedGradientEffect?: boolean;
  // New animated background system (takes precedence over the legacy booleans
  // above when set): effect id + colours/density/speed/opacity/size options.
  backgroundEffect?: import('@/lib/backgroundEffects').BackgroundEffectConfig | null;
  /** Conditional background effects: first matching rule overrides
   * backgroundEffect ({type:'none'} = force off). */
  backgroundEffectConditions?: Array<{
    id: string;
    entityId?: string;
    attributePath?: string;
    operator?: string;
    value?: string;
    effect: import('@/lib/backgroundEffects').BackgroundEffectConfig;
  }>;
  /** Scene lighting over the dashboard background (or over everything):
   * an ambient tint and key light that follow the time of day, the sun or an
   * entity. See src/lib/sceneLighting. */
  sceneLighting?: import('@/lib/sceneLighting').SceneLightingConfig | null;
  refreshConfig?: RefreshConfig;

  floatingDotsAnimationSpeed1?: number;
  floatingDotsAnimationSpeed2?: number;

  modernGradientSphere1Speed?: number;
  modernGradientSphere2Speed?: number;
  modernGradientSphere3Speed?: number;
  modernGradientGlowSpeed?: number;
  modernGradientSphere1HexColor1?: string;
  modernGradientSphere1HexColor2?: string;
  modernGradientSphere2HexColor1?: string;
  modernGradientSphere2HexColor2?: string;
  modernGradientSphere3HexColor1?: string;
  modernGradientSphere3HexColor2?: string;
  modernGradientGlowHexColor?: string;

  animatedGradientSpeed?: number;
  animatedGradientColor1?: string;
  animatedGradientColor2?: string;
  animatedGradientColor3?: string;
  animatedGradientColor4?: string;

  transitionDurationMs?: number;
  /** "Virtual" media players: a physical speaker that shows up as two entities
   * (its native integration + Music Assistant). Widgets can target a pair via
   * entityId "pair:<id>" and Dashable resolves the active source. */
  mediaDevicePairs?: MediaDevicePair[];
  conditionalNavConfig?: ConditionalNavigationConfig;
  /** Kiosk lock: with these on, view mode refuses Escape-to-edit (web) and
   * hides the panel toolbar (HACS) until an "Unlock kiosk controls" action —
   * typically a keypad's success action — temporarily unlocks them. */
  kioskLockEscape?: boolean;
  kioskLockPanelToolbar?: boolean;
  conditionalVisibilityConfig?: ConditionalVisibilityConfig;
  thumbnailUrl?: string;
  needsThumbnailUpdate?: boolean;
  createdAt?: any;
}

export interface WidgetMetadata {
  id: string; // matches widget.type
  description: string;
  imageUrl: string;
  documentation?: string;
}

// New type for saved widget templates
export interface SavedWidgetConfig {
  id: string; // Document ID in Firestore
  name: string; // User-defined template name
  description?: string;
  previewImage?: string;
  widgets: WidgetConfig[]; // Array containing the widget and its children (if a group)
  createdAt: Timestamp;
  /** Set when an existing template is overwritten via "Save to existing". */
  updatedAt?: Timestamp;
}
