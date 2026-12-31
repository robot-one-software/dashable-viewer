

'use client';

// src/components/dashboard/widget-properties/properties-constants.ts

import type { WidgetConfig, ConditionConfig, TransformConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { ANIMATED_WEATHER_NEW_WIDGET } from '@/lib/animatedWeather/config';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd } from 'lucide-react';
import { format } from 'date-fns';
import { formatClock } from '@/lib/entityExtras';
import { SHOW_KEYS as ANIMATED_WEATHER_SHOW_KEYS } from '@/lib/animatedWeather/config';
import { resolveTimeValue, sourceUnitHint, timeUnitAbbr, parseDuration, parseInstant, formatDurationCompact } from '@/lib/timeValue';
import { evaluateCondition as evaluateConditionImpl, readEntityPath } from '@/lib/conditions';
import { BUILT_IN_FONT_OPTIONS } from '@/lib/userFonts';

// The built-in families. Pickers add the user's own Google Fonts library on
// top through useFontOptions(); see src/lib/userFonts.ts.
export const FONT_OPTIONS = BUILT_IN_FONT_OPTIONS;

export const FONT_WEIGHT_OPTIONS = [
  { value: '100', label: 'Thin (100)' },
  { value: '200', label: 'Extra Light (200)' },
  { value: '300', label: 'Light (300)' },
  { value: '400', label: 'Normal (400)' },
  { value: '500', label: 'Medium (500)' },
  { value: '600', label: 'Semi-Bold (600)' },
  { value: '700', label: 'Bold (700)' },
  { value: '800', label: 'Extra Bold (800)' },
  { value: '900', label: 'Black (900)' },
];

export const TEXT_ALIGN_OPTIONS = [
  { value: 'left', label: 'Left', icon: AlignLeft },
  { value: 'center', label: 'Center', icon: AlignCenter },
  { value: 'right', label: 'Right', icon: AlignRight },
];

export const VERTICAL_ALIGN_OPTIONS = [
  { value: 'top', label: 'Top', icon: AlignVerticalJustifyStart },
  { value: 'middle', label: 'Middle', icon: AlignVerticalJustifyCenter },
  { value: 'bottom', label: 'Bottom', icon: AlignVerticalJustifyEnd },
];
export const DEFAULT_VERTICAL_ALIGN = 'middle' as const;
export const DEFAULT_LABEL_TEXT_COLOR = 'hsl(var(--foreground))';


export const IMAGE_FIT_OPTIONS = [
  { value: 'cover', label: 'Cover (Crop to fit)' },
  { value: 'contain', label: 'Contain (Fit within bounds)' },
  { value: 'fill', label: 'Fill (Stretch to fit)' },
  { value: 'scale-down', label: 'Scale Down (If larger)' },
  { value: 'none', label: 'None (Original size)' },
];

export const MIN_WIDGET_WIDTH_PX = 1;
export const MIN_WIDGET_HEIGHT_PX = 1;
export const MIN_FONT_SIZE_PX = 8;

// General defaults
export const DEFAULT_TRANSPARENT_BACKGROUND = true;
export const DEFAULT_NO_BORDER = true;
export const DEFAULT_DASHBOARD_BACKGROUND_COLOR_FALLBACK = '#1A1A1A';
export const DEFAULT_IMAGE_OPACITY = 1;
export const DEFAULT_IMAGE_SCALE = 100;

// Icon Widget Defaults
export const DEFAULT_ICON_NAME = 'Home';
export const DEFAULT_ICON_COLOR = 'hsl(var(--foreground))';
export const DEFAULT_ICON_FILL_COLOR = 'none';
export const DEFAULT_ICON_SIZE_PX = 48;
export const DEFAULT_BACKGROUND_COLOR = 'transparent';
export const DEFAULT_ANIMATION_TYPE = 'none' as NonNullable<WidgetConfig['animationType']>;
export const DEFAULT_ANIMATION_DURATION = 4;
export const DEFAULT_ROTATION_SPEED = 10;


// Background Effect Constants
// Speeds/Durations
export const DEFAULT_FLOATING_DOTS_SPEED1 = 44;
export const DEFAULT_FLOATING_DOTS_SPEED2 = 42;
export const DEFAULT_MODERN_GRADIENT_SPHERE1_SPEED = 15;
export const DEFAULT_MODERN_GRADIENT_SPHERE2_SPEED = 18;
export const DEFAULT_MODERN_GRADIENT_SPHERE3_SPEED = 20;
export const DEFAULT_MODERN_GRADIENT_GLOW_SPEED = 8;
export const DEFAULT_ANIMATED_GRADIENT_SPEED = 15;
export const DEFAULT_TRANSITION_DURATION_MS = 500;

// Animated Gradient Colors
export const DEFAULT_ANIMATED_GRADIENT_COLOR1 = '#ee7752';
export const DEFAULT_ANIMATED_GRADIENT_COLOR2 = '#e73c7e';
export const DEFAULT_ANIMATED_GRADIENT_COLOR3 = '#23a6d5';
export const DEFAULT_ANIMATED_GRADIENT_COLOR4 = '#23d5ab';

// Modern Gradient HEX Colors
export const DEFAULT_MG_S1_HEX1 = '#FF0080'; export const MG_S1_ALPHA1 = 0.8;
export const DEFAULT_MG_S1_HEX2 = '#FF6600'; export const MG_S1_ALPHA2 = 0.4;
export const DEFAULT_MG_S2_HEX1 = '#4800FF'; export const MG_S2_ALPHA1 = 0.8;
export const DEFAULT_MG_S2_HEX2 = '#00B7FF'; export const MG_S2_ALPHA2 = 0.4;
export const DEFAULT_MG_S3_HEX1 = '#8559FF'; export const MG_S3_ALPHA1 = 0.5;
export const DEFAULT_MG_S3_HEX2 = '#62D8F9'; export const MG_S3_ALPHA2 = 0.3;
export const DEFAULT_MG_GLOW_HEX = '#4800FF'; export const MG_GLOW_ALPHA = 0.15;

// Visual Box Glass Effect Defaults
export const DEFAULT_ENABLE_GLASS_EFFECT = false;
export const DEFAULT_GLASS_EFFECT_COLOR = '#FFFFFF';
export const DEFAULT_GLASS_EFFECT_ALPHA = 0.1;
export const DEFAULT_GLASS_EFFECT_BLUR = 16;
export const DEFAULT_GLASS_EFFECT_OUTLINE_WIDTH = 1;
export const DEFAULT_GLASS_EFFECT_OUTLINE_COLOR = 'rgba(255, 255, 255, 0.18)';

// Visual Box Liquid Glass Effect Defaults
export const DEFAULT_ENABLE_LIQUID_GLASS_EFFECT = false;
export const DEFAULT_LIQUID_GLASS_BLUR = 16;
export const DEFAULT_LIQUID_GLASS_REFRACTION_STRENGTH = 8;
export const DEFAULT_LIQUID_GLASS_TINT_COLOR = '#FFFFFF';
export const DEFAULT_LIQUID_GLASS_TINT_OPACITY = 0.08;
export const DEFAULT_LIQUID_GLASS_SPECULAR_INTENSITY = 0.15;
export const DEFAULT_LIQUID_GLASS_SATURATION = 1.2;
export const DEFAULT_LIQUID_GLASS_BORDER_OPACITY = 0.15;

export const DEFAULT_LIFTED_PANEL_EFFECT = false;
export const DEFAULT_SUNKEN_PANEL_EFFECT = false;

// Visual Box Lifted Panel Defaults
export const DEFAULT_LIFTED_PANEL_SHADOW_COLOR_1 = 'hsla(0, 0%, 0%, 0.1)';
export const DEFAULT_LIFTED_PANEL_SHADOW_COLOR_2 = 'hsla(0, 0%, 100%, 0.2)';
export const DEFAULT_LIFTED_PANEL_OFFSET_Y = 10;
export const DEFAULT_LIFTED_PANEL_OFFSET_X = 0;
export const DEFAULT_LIFTED_PANEL_BLUR = 20;
export const DEFAULT_LIFTED_PANEL_SPREAD = -10;

// Visual Box Sunken Panel Defaults
export const DEFAULT_SUNKEN_PANEL_SHADOW_COLOR_1 = 'hsla(0, 0%, 0%, 0.15)';
export const DEFAULT_SUNKEN_PANEL_SHADOW_COLOR_2 = 'hsla(0, 0%, 100%, 0.1)';
export const DEFAULT_SUNKEN_PANEL_INSET = 3;
export const DEFAULT_SUNKEN_PANEL_BLUR = 5;
export const DEFAULT_PANEL_PADDING = 8;

// Visual Box Inner Shadow Defaults
export const DEFAULT_ENABLE_INNER_SHADOW_EFFECT = false;
export const DEFAULT_INNER_SHADOW_COLOR_1 = 'rgba(255,255,255,0.45)';
export const DEFAULT_INNER_SHADOW_COLOR_2 = 'rgba(94,104,121,0.3)';
export const DEFAULT_INNER_SHADOW_OFFSET_X = 5;
export const DEFAULT_INNER_SHADOW_OFFSET_Y = 5;
export const DEFAULT_INNER_SHADOW_BLUR = 9;

// Cropping properties
export const DEFAULT_CROP_TOP = 0;
export const DEFAULT_CROP_RIGHT = 0;
export const DEFAULT_CROP_BOTTOM = 0;
export const DEFAULT_CROP_LEFT = 0;

// Perspective properties
export const DEFAULT_PERSPECTIVE = 1000;
export const DEFAULT_ROTATE_X = 0;
export const DEFAULT_ROTATE_Y = 0;
export const DEFAULT_ROTATE_Z = 0;


// For Entity Display attributes
export const MAIN_STATE_DISPLAY_VALUE = "__MAIN_STATE__";

// Radial Progress Widget Defaults
export const DEFAULT_RADIAL_MIN_VALUE = 0;
export const DEFAULT_RADIAL_MAX_VALUE = 100;
export const DEFAULT_RADIAL_PROGRESS_COLOR = 'hsl(var(--primary))';
export const DEFAULT_RADIAL_TRACK_COLOR = 'hsl(var(--muted))';
export const DEFAULT_RADIAL_CENTER_TEXT_COLOR = 'hsl(var(--foreground))';
export const DEFAULT_RADIAL_CENTER_TEXT_FONT_SIZE_PX = 24;
export const DEFAULT_RADIAL_CENTER_TEXT_FONT_FAMILY = 'Inter';
export const DEFAULT_RADIAL_CENTER_TEXT_FONT_WEIGHT = '700';
export const DEFAULT_RADIAL_SHOW_UNIT = true;
export const DEFAULT_RADIAL_UNIT_TEXT = '%';
export const DEFAULT_RADIAL_UNIT_TEXT_COLOR = 'hsl(var(--muted-foreground))';
export const DEFAULT_RADIAL_UNIT_TEXT_FONT_SIZE_PX = 12;
export const DEFAULT_RADIAL_UNIT_TEXT_FONT_FAMILY = 'Inter';
export const DEFAULT_RADIAL_UNIT_TEXT_FONT_WEIGHT = '400';
export const DEFAULT_RADIAL_STROKE_WIDTH_PERCENTAGE = 15; // 15% of diameter
export const DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_Y = 0;
export const DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_X = 0;

// Multi-Line Chart / HA History Line Chart
export const DEFAULT_CHART_ENTITY_CONFIGS: WidgetConfig['entityConfigs'] = [];
export const DEFAULT_CHART_TIME_RANGE_HOURS = 6;
export const DEFAULT_CHART_STROKE_WIDTH = 2;
export const DEFAULT_CHART_SHOW_LEGEND = true;
export const DEFAULT_CHART_SHOW_X_AXIS = true;
export const DEFAULT_CHART_SHOW_Y_AXIS = true;
export const DEFAULT_CHART_SHOW_GRID = true;
export const DEFAULT_CHART_X_AXIS_TICK_FORMAT = "HH:mm";
export const DEFAULT_CHART_Y_AXIS_DOMAIN_MIN: 'auto' | number = 'auto';
export const DEFAULT_CHART_Y_AXIS_DOMAIN_MAX: 'auto' | number = 'auto';
// Using direct HEX values to avoid SVG HSL(var()) issues
export const DEFAULT_CHART_ENTITY_COLORS = ['#2209EE', '#D90DDE', '#0DDED5', '#DE650D', '#767676']; // Example direct HEX
export const DEFAULT_CHART_NO_ATTRIBUTES = false;
export const DEFAULT_CHART_SIGNIFICANT_CHANGES_ONLY = false;
export const DEFAULT_CHART_DISPLAY_TYPE = 'line';
export const DEFAULT_CHART_LINE_TYPE = 'monotone' as const;
export const DEFAULT_CHART_AREA_COLOR_1 = '#8884d8';
export const DEFAULT_CHART_AREA_COLOR_2 = '#82ca9d';
export const DEFAULT_CHART_AREA_OPACITY = 0.5;
export const DEFAULT_CHART_SMOOTHING_PERIOD_MINUTES = 0;

// Button Widget Defaults
export const DEFAULT_BUTTON_TEXT = 'Action';
export const DEFAULT_BUTTON_STYLE = 'default' as NonNullable<WidgetConfig['buttonStyle']>;
export const DEFAULT_BUTTON_FONT_FAMILY = 'Inter';
export const DEFAULT_BUTTON_FONT_SIZE_PX = 14;
export const DEFAULT_BUTTON_FONT_WEIGHT = '500';
export const DEFAULT_BUTTON_TEXT_COLOR = 'hsl(var(--primary-foreground))'; // For default style
export const DEFAULT_BUTTON_BACKGROUND_COLOR = 'hsl(var(--primary))';   // For default style
export const DEFAULT_BUTTON_CONDITIONAL_STYLING_ENABLED = false;
export const DEFAULT_BUTTON_CONDITIONAL_STYLING_CONFIGS: WidgetConfig['conditionalStylingConfigs'] = [];
// Frutiger button style
export const DEFAULT_FRUTIGER_TOP_COLOR = '#006caa';
export const DEFAULT_FRUTIGER_BOTTOM_COLOR = '#00c3ff';
export const DEFAULT_FRUTIGER_INNER_TOP_COLOR = '#00526a';
export const DEFAULT_FRUTIGER_INNER_BOTTOM_COLOR = '#009dcd';
export const DEFAULT_FRUTIGER_TEXT_SHADOW_COLOR = 'rgba(0, 0, 0, 0.66)';
// Lifted button style
export const DEFAULT_LIFTED_INNER_COLOR = 'hsla(144deg, 10%, 22%, 0.35)';
export const DEFAULT_LIFTED_OUTER_COLOR = 'hsla(144deg, 10%, 22%, 0.25)';
export const DEFAULT_LIFTED_GLOW_INNER_COLOR = 'hsla(144deg, 83%, 100%, 0)';
export const DEFAULT_LIFTED_GLOW_OUTER_COLOR = 'hsla(144deg, 83%, 100%, 0)';
export const DEFAULT_LIFTED_TEXT_COLOR = 'hsla(144deg, 50%, 94%, 0.7)';
export const DEFAULT_LIFTED_TEXT_SHADOW_COLOR = 'hsl(144, 50%, 30%, 0.4)';


// Toggle Slider Widget Defaults
export const DEFAULT_SLIDER_TRACK_COLOR_ON_HEX = '#4ADE80'; // Green-400
export const DEFAULT_SLIDER_TRACK_COLOR_OFF_HEX = '#9CA3AF'; // Gray-400
export const DEFAULT_SLIDER_TEXT_COLOR_ON_HEX = '#FFFFFF';
export const DEFAULT_SLIDER_TEXT_COLOR_OFF_HEX = '#E5E7EB';
export const DEFAULT_COLOR_SELECTION_DURATION = 5;

// Power Button Style for Toggle Switch
export const DEFAULT_POWER_BUTTON_OFF_COLOR = '#636363';
export const DEFAULT_POWER_BUTTON_BORDER_OFF = '#7E7E7E';
export const DEFAULT_POWER_BUTTON_SHADOW_OFF = '#020202';
export const DEFAULT_POWER_BUTTON_ON_COLOR = '#92b4b8';
export const DEFAULT_POWER_BUTTON_BORDER_ON = '#FFFFFF';
export const DEFAULT_POWER_BUTTON_GLOW_COLOR = '#97f3ff';
export const DEFAULT_POWER_BUTTON_SCALE_FACTOR = 0.25;

// Light Control Widget
export const DEFAULT_LIGHT_MATCH_COLOR = false;

export const CONDITIONAL_OPERATORS = [
  { value: 'eq', label: 'Equals (==)' },
  { value: 'ne', label: 'Not Equals (!=)' },
  { value: 'gt', label: 'Greater Than (>)' },
  { value: 'gte', label: 'Greater Than or Equals (>=)' },
  { value: 'lt', label: 'Less Than (<)' },
  { value: 'lte', label: 'Less Than or Equals (<=)' },
  { value: 'includes', label: 'Includes' },
  { value: 'not_includes', label: 'Does Not Include' },
  { value: 'is_null', label: 'Is Null or Blank' },
  { value: 'is_not_null', label: 'Is Not Null or Blank' },
];

export const HA_WIDGET_TYPES = [
  'advanced-entity-display', 'toggle-switch', 'image-widget', 'slider-widget',
  'media-player-widget', 'gauge-widget', 'sunrise-sunset-widget', 'camera-stream-widget',
  'light-control-widget', 'thermostat-widget', 'radial-progress-widget', 'radial-gauge-widget', 'linear-gauge-widget', 'ha-history-line-chart-widget', 'button-widget',
  'icon-widget', 'label-widget', 'label-visual-box-widget', 'visual-box', 'entity-value', 'round-thermostat', 'power-button', 'toggle-slider',
  'countdown-widget', 'agenda-widget', 'calendar-widget', 'connection-monitor', 'color-light-widget', 'color-picker-widget', 'insight-graph-widget', 'flip-widget', 'smart-group-widget',
  'select-widget', 'entity-table-widget', 'todo-list-widget', 'keypad-widget', 'energy-flow-widget',
  'light-source', 'curator-widget', 'trend-widget', 'breakdown-widget', 'chart-widget',
  'speaker-group-widget', 'music-browser-widget', 'status-grid-widget',
];

// Ring Clock Widget Defaults
export const DEFAULT_RING_CLOCK_ON_TEXT_COLOR = 'rgba(230,230,230,1)';
export const DEFAULT_RING_CLOCK_ON_TEXT_SHADOW = '0 0px 50px rgba(255,255,255,.75), 0 0px 150px rgba(255,255,255,0.5), 0 0px 200px rgba(255,255,255,0)';
export const DEFAULT_RING_CLOCK_OFF_TEXT_COLOR = 'transparent';
export const DEFAULT_RING_CLOCK_OFF_TEXT_SHADOW = '0 1px 1px rgba(255,255,255,0.35), 0 -1px 1px rgba(0,0,0,0.15)';
export const DEFAULT_RING_COLOR = 'rgba(66, 66, 66, 0.5)';
export const DEFAULT_ACTIVE_RING_COLOR = '#424242';
export const DEFAULT_RING_CLOCK_GLOW_COLOR = '#DE6200';
export const DEFAULT_RING_CLOCK_SHOW_DATE = false;
export const DEFAULT_RING_CLOCK_DAY_OF_WEEK_FORMAT = 'EEEE';
export const DEFAULT_RING_CLOCK_MONTH_FORMAT = 'MMMM';
export const DEFAULT_RING_CLOCK_DAY_OF_MONTH_FORMAT = 'd';
export const DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_FAMILY = 'Inter';
export const DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_SIZE = 18;
export const DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_WEIGHT = '400';
export const DEFAULT_RING_CLOCK_DAY_OF_WEEK_COLOR = '#FFFFFF';
export const DEFAULT_RING_CLOCK_MONTH_FONT_FAMILY = 'Inter';
export const DEFAULT_RING_CLOCK_MONTH_FONT_SIZE = 18;
export const DEFAULT_RING_CLOCK_MONTH_FONT_WEIGHT = '400';
export const DEFAULT_RING_CLOCK_MONTH_COLOR = '#FFFFFF';
export const DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_FAMILY = 'Orbitron';
export const DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_SIZE = 64;
export const DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_WEIGHT = '700';
export const DEFAULT_RING_CLOCK_DAY_OF_MONTH_COLOR = '#FFFFFF';

// Split Flap Display Specific
export const DEFAULT_SPLIT_FLAP_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'split-flap-display', x: 10, y: 10, width: 400, height: 100,
  splitFlapCharsPerLine: 10,
  splitFlapNumLines: 1,
  splitFlapFlipSpeed: 0.25,
  textAlign: 'center',
  splitFlapCharSet: 'full',
  splitFlapTextColor: '#AAAAAA',
  splitFlapBackgroundColor: '#222222',
  splitFlapBorderColor: '#000000',
  splitFlapBorderWidth: 5,
  transparentBackground: true, noBorder: true,
};

// Historical Ticker Widget
export const DEFAULT_HISTORICAL_TICKER_SPEED = 20;
export const DEFAULT_HISTORICAL_TICKER_TEXT_ALIGN = 'left' as const;
export const DEFAULT_HISTORICAL_TICKER_VERTICAL_ALIGN = 'middle' as const;
export const DEFAULT_HISTORICAL_TICKER_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'historical-ticker-widget', x: 10, y: 10, width: 300, height: 50,
  historyMaxItems: 10,
  historyMaxAgeMinutes: 720,
  historyDisplayMode: 'ticker-left',
  historyItemDisplayDuration: 3000,
  historyItemTransitionDuration: 500,
  historyItemGap: 20,
  historyTickerSpeed: DEFAULT_HISTORICAL_TICKER_SPEED,
  fontSize: 14,
  fontFamily: 'Inter',
  fontWeight: '400',
  textColor: 'hsl(var(--foreground))',
  textAlign: DEFAULT_HISTORICAL_TICKER_TEXT_ALIGN,
  verticalAlign: DEFAULT_HISTORICAL_TICKER_VERTICAL_ALIGN,
  transparentBackground: true, noBorder: true,
};

// Notification Widget Defaults
export const DEFAULT_NOTIFICATION_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'notification-widget', x: 10, y: 10, width: 100, height: 100,
  iconName: 'Megaphone',
  iconSize: 48,
  transparentBackground: true,
  noBorder: true,
};

const DEFAULT_ANNOUNCE_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'announce-widget',
  x: 10, y: 10, width: 200, height: 40,
  transparentBackground: true, noBorder: true,
  audioConfig: {
    enabled: true,
    mode: 'tts',
    announceOnValueChange: true,
  }
};

const DEFAULT_GARAGE_DOOR_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'garage-door-widget', x: 10, y: 10, width: 300, height: 200, transparentBackground: true, noBorder: true };
const DEFAULT_LABEL_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'label-widget', x: 10, y: 10, width: 150, height: 30, labelText: 'Label', transparentBackground: true, noBorder: true, };
const DEFAULT_ENTITY_VALUE_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'entity-value', x: 10, y: 10, width: 200, height: 50, transparentBackground: true, noBorder: true,
  autoHideEnabled: false, autoHideTimeoutSeconds: 5, autoHideAnimation: 'fade'
};
const DEFAULT_TOGGLE_SLIDER_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'toggle-slider', x: 10, y: 10, width: 120, height: 50 };
const DEFAULT_POWER_BUTTON_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'power-button', x: 10, y: 10, width: 80, height: 80, transparentBackground: true, noBorder: true, };
const DEFAULT_IMAGE_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'image-widget', x: 10, y: 10, width: 200, height: 150,
  entityId: null,
  imageAttribute: null,
  buttonActionType: null,
  targetDashboardId: null,
  navigateToFullScreen: false,
  serviceDomain: null,
  serviceName: null,
  serviceData: '',
  serviceTargetEntityId: null,
  actionToggleTargets: [],
  actionToggleType: 'manual',
  backgroundColor: '#000000',
  imageFit: 'contain',
  rotation: 0,
};
const DEFAULT_ICON_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'icon-widget', x: 10, y: 10, width: 80, height: 80, transparentBackground: true, noBorder: true, };
const DEFAULT_VISUAL_BOX_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'visual-box', x: 10, y: 10, width: 200, height: 200 };
// Light Source: a transparent box whose glow spills past it (src/lib/lightSource.ts).
const DEFAULT_LIGHT_SOURCE_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'light-source', x: 10, y: 10, width: 160, height: 160, transparentBackground: true, noBorder: true,
  lightType: 'point', lightColor: '#ffd27a', lightBrightness: 80, lightBeamAngle: 70, lightFocus: 60, lightThrow: 50,
  lightOrigin: 'center', lightSpill: true, lightBlend: 'screen',
};
const DEFAULT_LABEL_VISUAL_BOX_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'label-visual-box-widget', x: 10, y: 10, width: 400, height: 300,
  labelVisualBoxSelectedLabels: [],
  labelVisualBoxItemWidth: 100, labelVisualBoxItemHeight: 100, labelVisualBoxGap: 8,
  labelVisualBoxShowName: true, labelVisualBoxNameX: 50, labelVisualBoxNameY: 80,
  labelVisualBoxShowState: true, labelVisualBoxStateX: 50, labelVisualBoxStateY: 50,
  visualBoxShape: 'rectangle',
};
const DEFAULT_SLIDER_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'slider-widget', x: 10, y: 10, width: 200, height: 40, noBorder: true, transparentBackground: true, };
const DEFAULT_MEDIA_PLAYER_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'media-player-widget', x: 10, y: 10, width: 300, height: 150 };
const DEFAULT_GAUGE_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'gauge-widget', x: 10, y: 10, width: 200, height: 120 };
const DEFAULT_WEATHER_FORECAST_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'weather-forecast-widget', x: 10, y: 10, width: 300, height: 200, temperatureUnit: 'celsius' };
const DEFAULT_DIGITAL_CLOCK_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'digital-clock-widget', x: 10, y: 10, width: 250, height: 80, fontSize: 48, fontFamily: 'Orbitron', fontWeight: '700', textColor: 'hsl(var(--primary))', textAlign: 'left', timeFormat_showSeconds: true, timeFormat_is24Hour: false, timeFormat_showAmPm: true, transparentBackground: true, noBorder: true, };
const DEFAULT_DIGITAL_DATE_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'digital-date-widget', x: 10, y: 10, width: 250, height: 50, transparentBackground: true, noBorder: true, };
export const DEFAULT_SHOW_CURRENT_TEMP = true;
const DEFAULT_CURRENT_WEATHER_ICON_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'current-weather-icon-widget', x: 10, y: 10, width: 100, height: 100, temperatureUnit: 'celsius', showCurrentTemp: DEFAULT_SHOW_CURRENT_TEMP, };
const DEFAULT_SUNRISE_SUNSET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'sunrise-sunset-widget', x: 10, y: 10, width: 250, height: 150 };
const DEFAULT_CAMERA_STREAM_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'camera-stream-widget', x: 10, y: 10, width: 320, height: 240 };
const DEFAULT_LIGHT_CONTROL_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'light-control-widget', x: 10, y: 10, width: 220, height: 70 };
const DEFAULT_LOCAL_MEDIA_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'local-media-widget', x: 10, y: 10, width: 320, height: 240 };
const DEFAULT_WEBRTC_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'webrtc-widget', x: 10, y: 10, width: 320, height: 240 };
const DEFAULT_THERMOSTAT_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'thermostat-widget', x: 10, y: 10, width: 200, height: 280 };
const DEFAULT_ROUND_THERMOSTAT_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'round-thermostat', x: 10, y: 10, width: 200, height: 200 };
const DEFAULT_CURRENT_AND_FORECAST_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'current-and-forecast-weather-widget', x: 10, y: 10, width: 300, height: 250, temperatureUnit: 'celsius' };
// Animated Weather. 420x300 is the box its particle densities are authored
// against (motion.ts REFERENCE_AREA), so the default size is the one the look
// was tuned at. Everything that is not geometry comes from
// ANIMATED_WEATHER_NEW_WIDGET in src/lib/animatedWeather/config.ts — including
// `noBorder`, because the sky is its own surface and a card border around it
// reads as a mistake — so there is one place those live and one place a test
// can read them.
const DEFAULT_ANIMATED_WEATHER_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'animated-weather-widget', x: 10, y: 10, width: 420, height: 300,
  ...ANIMATED_WEATHER_NEW_WIDGET,
};
const DEFAULT_RADIAL_PROGRESS_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'radial-progress-widget', x: 10, y: 10, width: 150, height: 150 };
// The Radial Gauge replaces Gauge and Radial Progress in the Add list. A new one
// starts as a glowing gradient ring with no card behind it.
const DEFAULT_RADIAL_GAUGE_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'radial-gauge-widget', x: 10, y: 10, width: 160, height: 160,
  minValue: 0, maxValue: 100, radialPreset: 'ring', strokeWidthPercentage: 10,
  radialColorMode: 'gradient', progressColor: '#38bdf8', radialGradientEndColor: '#8b5cf6', radialGlow: true,
  transparentBackground: true, noBorder: true,
};
const DEFAULT_CHART_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'chart-widget', x: 10, y: 10, width: 360, height: 200, chartKind: 'area' };
const DEFAULT_SPEAKER_GROUP_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'speaker-group-widget', x: 10, y: 10, width: 300, height: 240, backgroundColor: '#111827', noBorder: true, borderRadiusTopLeft: 22, borderRadiusTopRight: 22, borderRadiusBottomRight: 22, borderRadiusBottomLeft: 22 };
const DEFAULT_MUSIC_BROWSER_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'music-browser-widget', x: 10, y: 10, width: 380, height: 360, musicMode: 'library', musicMediaType: 'playlist', backgroundColor: '#111827', noBorder: true, borderRadiusTopLeft: 22, borderRadiusTopRight: 22, borderRadiusBottomRight: 22, borderRadiusBottomLeft: 22 };
const DEFAULT_STATUS_GRID_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'status-grid-widget', x: 10, y: 10, width: 380, height: 260, statusLayout: 'grid', statusShape: 'hexagon', statusShowHeader: true, backgroundColor: '#111827', noBorder: true, borderRadiusTopLeft: 22, borderRadiusTopRight: 22, borderRadiusBottomRight: 22, borderRadiusBottomLeft: 22 };
const DEFAULT_BREAKDOWN_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'breakdown-widget', x: 10, y: 10, width: 340, height: 200, breakdownKind: 'donut' };
const DEFAULT_TREND_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'trend-widget', x: 10, y: 10, width: 200, height: 26, transparentBackground: true, noBorder: true, trendPeriod: '24h' };
const DEFAULT_LINEAR_GAUGE_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'linear-gauge-widget', x: 10, y: 10, width: 320, height: 90,
  minValue: 0, maxValue: 100, transparentBackground: true,
};
const DEFAULT_HA_HISTORY_LINE_CHART_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'ha-history-line-chart-widget', x: 10, y: 10, width: 400, height: 250 };
const DEFAULT_SELECT_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'select-widget', x: 10, y: 10, width: 220, height: 64, transparentBackground: true };
const DEFAULT_TODO_LIST_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'todo-list-widget', x: 10, y: 10, width: 300, height: 340 };
const DEFAULT_KEYPAD_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'keypad-widget', x: 10, y: 10, width: 240, height: 330, keypadMode: 'unlock' };
const DEFAULT_ENERGY_FLOW_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'energy-flow-widget', x: 10, y: 10, width: 400, height: 330 };
const DEFAULT_ENTITY_TABLE_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'entity-table-widget', x: 10, y: 10, width: 340, height: 260,
  tableShowHeader: true, tableSortBy: 'name',
};
const DEFAULT_BUTTON_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'button-widget', x: 10, y: 10, width: 120, height: 40 };
const DEFAULT_COUNTDOWN_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'countdown-widget', x: 10, y: 10, width: 300, height: 60 };
const DEFAULT_AGENDA_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'agenda-widget', x: 10, y: 10, width: 280, height: 350 };
const DEFAULT_ANALOG_CLOCK_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'analog-clock', x: 10, y: 10, width: 150, height: 150 };
const DEFAULT_RING_CLOCK_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'ring-clock', x: 10, y: 10, width: 250, height: 250 };
const DEFAULT_CONNECTION_MONITOR_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'connection-monitor', x: 10, y: 10, width: 120, height: 50 };
const DEFAULT_CALENDAR_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'calendar-widget', x: 10, y: 10, width: 250, height: 250 };
const DEFAULT_MEDIA_PRESET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'media-preset', x: 10, y: 10, width: 320, height: 240, buttonsPerLine: 3, numRows: 2 };
const DEFAULT_MULTI_SELECT_TOGGLE_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'multi-select-toggle', x: 10, y: 10, width: 240, height: 40 };
const DEFAULT_PLACEHOLDER_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'placeholder-widget', x: 10, y: 10, width: 100, height: 100, placeholderActions: [] };
const DEFAULT_STAGE_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'stage-widget', x: 10, y: 10, width: 480, height: 300, stageMembers: [], stageLayout: 'auto', stageGap: 8, stageTransitionMs: 300 };
const DEFAULT_WEB_SNIPPET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'web-snippet', x: 10, y: 10, width: 400, height: 300, url: '', refreshIntervalMinutes: 0 };
const DEFAULT_COLOR_LIGHT_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = { type: 'color-light-widget', x: 10, y: 10, width: 220, height: 120, expandedHeight: 340, autoCloseDelay: 0, showBackgroundGlow: true };

// Color Picker Widget Defaults
export const DEFAULT_COLOR_PICKER_LAYOUT = 'grid' as const;
export const DEFAULT_COLOR_PICKER_DOT_SIZE = 24;
export const DEFAULT_COLOR_PICKER_GAP = 8;
export const DEFAULT_COLOR_PICKER_COLUMNS = 6;
export const DEFAULT_COLOR_PICKER_ROWS = 3;
export const DEFAULT_COLOR_PICKER_COLOR_COUNT = 16;
export const DEFAULT_COLOR_PICKER_PRESET = 'rainbow' as const;

// Preset color palettes
export const COLOR_PICKER_PRESETS: Record<string, { name: string; colors: string[] }> = {
  rainbow: {
    name: 'Rainbow',
    colors: [
      '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
      '#10b981', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6',
      '#a855f7', '#d946ef', '#ec4899', '#f43f5e'
    ]
  },
  warm: {
    name: 'Warm',
    colors: [
      '#fef2f2', '#fee2e2', '#fecaca', '#fca5a5', '#f87171', '#ef4444',
      '#dc2626', '#b91c1c', '#991b1b', '#7f1d1d', '#ffedd5', '#fed7aa',
      '#fdba74', '#fb923c', '#f97316', '#ea580c'
    ]
  },
  cool: {
    name: 'Cool',
    colors: [
      '#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4',
      '#0891b2', '#0e7490', '#155e75', '#164e63', '#eff6ff', '#dbeafe',
      '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6'
    ]
  },
  vivid: {
    name: 'Vivid',
    colors: [
      '#ff0000', '#ff8000', '#ffff00', '#80ff00', '#00ff00', '#00ff80',
      '#00ffff', '#0080ff', '#0000ff', '#8000ff', '#ff00ff', '#ff0080'
    ]
  },
  pastel: {
    name: 'Pastel',
    colors: [
      '#fecdd3', '#fed7aa', '#fef08a', '#d9f99d', '#bbf7d0', '#a7f3d0',
      '#a5f3fc', '#bae6fd', '#c7d2fe', '#ddd6fe', '#f5d0fe', '#fbcfe8'
    ]
  },
};

// Convert HSL to Hex
export const hslToHex = (h: number, s: number, l: number): string => {
  l /= 100;
  const a = s * Math.min(l, 1 - l) / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

// Generate N colors within a hue range
export const generateHueRangeColors = (
  count: number,
  hueStart: number,
  hueEnd: number,
  saturation: number = 80,
  lightness: number = 55
): string[] => {
  const colors: string[] = [];
  const hueRange = hueEnd >= hueStart ? hueEnd - hueStart : (360 - hueStart) + hueEnd;

  for (let i = 0; i < count; i++) {
    const hue = (hueStart + (hueRange / count) * i) % 360;
    colors.push(hslToHex(hue, saturation, lightness));
  }
  return colors;
};

// Generate N colors evenly distributed around the full color wheel
export const generateRainbowColors = (count: number, saturation: number = 80, lightness: number = 55): string[] => {
  return generateHueRangeColors(count, 0, 360, saturation, lightness);
};

// Preset color generation configurations
const PRESET_COLOR_CONFIGS: Record<string, { hueStart: number; hueEnd: number; saturation: number; lightness: number }> = {
  rainbow: { hueStart: 0, hueEnd: 360, saturation: 80, lightness: 55 },
  warm: { hueStart: 0, hueEnd: 60, saturation: 85, lightness: 55 },      // Reds, oranges, yellows
  cool: { hueStart: 180, hueEnd: 260, saturation: 75, lightness: 55 },   // Cyans, blues, purples
  vivid: { hueStart: 0, hueEnd: 360, saturation: 100, lightness: 50 },   // Full rainbow, max saturation
  pastel: { hueStart: 0, hueEnd: 360, saturation: 60, lightness: 75 },   // Full rainbow, soft & light
};

// Generate colors for a preset with any count
export const generatePresetColors = (preset: string, count: number): string[] => {
  const config = PRESET_COLOR_CONFIGS[preset] || PRESET_COLOR_CONFIGS.rainbow;
  return generateHueRangeColors(count, config.hueStart, config.hueEnd, config.saturation, config.lightness);
};

// Get colors for a preset or generate dynamic colors
export const getColorPickerColors = (
  preset: string | undefined,
  colorCount: number | undefined,
  customColors: string[] | undefined
): string[] => {
  if (preset === 'custom' && customColors && customColors.length > 0) {
    return customColors;
  }

  const count = colorCount || DEFAULT_COLOR_PICKER_COLOR_COUNT;
  const effectivePreset = preset || 'rainbow';

  // Generate colors based on preset theme
  if (effectivePreset !== 'custom' && PRESET_COLOR_CONFIGS[effectivePreset]) {
    return generatePresetColors(effectivePreset, count);
  }

  // Fallback to rainbow
  return generateRainbowColors(count);
};

export const DEFAULT_COLOR_PICKER_COLORS = COLOR_PICKER_PRESETS.rainbow.colors;
export const DEFAULT_COLOR_PICKER_COLOR_TEMPS = [2700, 3000, 4000, 5000, 6500];

const DEFAULT_COLOR_PICKER_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'color-picker-widget',
  x: 10, y: 10, width: 200, height: 120,
  transparentBackground: true,
  noBorder: true,
  colorPickerLayout: 'grid',
  colorPickerDotSize: DEFAULT_COLOR_PICKER_DOT_SIZE,
  colorPickerGap: DEFAULT_COLOR_PICKER_GAP,
  colorPickerColumns: DEFAULT_COLOR_PICKER_COLUMNS,
  colorPickerRows: DEFAULT_COLOR_PICKER_ROWS,
  colorPickerEnableColors: true,
  colorPickerEnableColorTemp: false,
  colorPickerPreset: DEFAULT_COLOR_PICKER_PRESET,
  colorPickerColorCount: DEFAULT_COLOR_PICKER_COLOR_COUNT,
  colorPickerColorTemps: DEFAULT_COLOR_PICKER_COLOR_TEMPS,
};

const DEFAULT_INSIGHT_GRAPH_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'insight-graph-widget',
  x: 10, y: 10, width: 400, height: 250,
  timeRangeHours: 24,
  chartStrokeWidth: 3,
  showLegend: true,
  showXAxis: true,
  showYAxis: true,
  showGrid: false, // Default to cleaner look
  chartDisplayType: 'area', // Default to Area for "alive" feel
  chartLineType: 'monotone',
  backgroundColor: '#00000000', // Transparent default
  transparentBackground: true,
  noBorder: true,
  smoothingPeriodMinutes: 0,
};


export const DEFAULT_VECTOR_DRAWING_CONFIG: Omit<WidgetConfig, 'id'> = {
  ...DEFAULT_VISUAL_BOX_CONFIG,
  type: 'vector-drawing-widget',
  dashboardId: '',
  svgPath: 'M 10 10 H 90 V 90 H 10 L 10 10',
  fillColor: 'rgba(136, 136, 136, 0.5)',
  strokeColor: '#FFFFFF',
  strokeWidth: 2,
  pathSmoothing: true,
};

export const DEFAULT_FLIP_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'flip-widget',
  x: 10, y: 10, width: 300, height: 200,
  flipTrigger: 'click',
  flipAutoReturn: false,
  flipAutoReturnDelay: 5,
  flipAnimationType: 'flip-horizontal',
  enableFlipResizing: false,
  // With three or more views the other sides would show through the front.
  flipHideBackfaces: true,
  childWidgetIds: [],
  flipBackChildWidgetIds: [],
  transparentBackground: true,
  noBorder: false, // Border visible by default so the widget is easier to find
};




export const DEFAULT_COLLECTION_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'collection-widget',
  x: 10, y: 10, width: 420, height: 240,
  childWidgetIds: [],
  transparentBackground: true,
  noBorder: false,
  collectionConfig: {
    source: {},
    transform: {},
    display: { style: 'rotate', displayDurationMs: 8000, transitionDurationMs: 600, transition: 'fade', pauseOnHover: true },
  },
};

// Curator widget: layout options default to the bundled card's (see
// src/lib/curator.ts); only the entity and a size are stored up front.
export const DEFAULT_CURATOR_WIDGET_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'curator-widget',
  x: 10, y: 10, width: 420, height: 360,
  transparentBackground: false,
  noBorder: false,
  borderRadiusTopLeft: 12, borderRadiusTopRight: 12, borderRadiusBottomRight: 12, borderRadiusBottomLeft: 12,
  curatorConfig: {},
};

export const DEFAULT_SMART_GROUP_CONFIG: Omit<WidgetConfig, 'id'> = {
  type: 'smart-group-widget',
  x: 10, y: 10, width: 300, height: 300,
  transparentBackground: true,
  noBorder: true,
  smartGroupConfig: {
    source: {
      labels: [],
      areas: [],
      domains: [],
      includeEntities: [],
      excludeEntities: [],
    },
    layout: {
      type: 'grid',
      gap: 8,
      itemWidth: 100,
      itemHeight: 100,
    }
  }
};

// --- Widget Default Configs ---
/**
 * Add-list presets: an existing component set up for one job, so the list has
 * a name for it. A dial is a Radial Gauge that is dragged; a weather sky is the
 * Animated Weather widget with every readout off, to sit behind a card.
 */
export const DIAL_PRESET_CONFIG: Omit<WidgetConfig, 'id'> = {
  ...DEFAULT_RADIAL_GAUGE_CONFIG,
  width: 200, height: 200,
  radialPreset: 'dial', radialStartAngle: 225, radialSweep: 270, radialDirection: 'cw', radialCaps: 'round', radialIndicator: 'fill', radialTrack: 'solid',
  strokeWidthPercentage: 8, radialGlow: false,
  radialControl: true, rangeFromEntity: true,
};
export const WEATHER_SKY_PRESET_CONFIG: Omit<WidgetConfig, 'id'> = {
  ...DEFAULT_ANIMATED_WEATHER_CONFIG,
  aniWeatherShow: Object.fromEntries(ANIMATED_WEATHER_SHOW_KEYS.map(key => [key, false])),
  aniWeatherShowCelestial: true,
};

export const WIDGET_TEMPLATES: Record<string, Omit<WidgetConfig, 'id'>> = {
  'label-widget': DEFAULT_LABEL_CONFIG,
  'label-visual-box-widget': DEFAULT_LABEL_VISUAL_BOX_CONFIG,
  'entity-value': DEFAULT_ENTITY_VALUE_CONFIG,
  'announce-widget': DEFAULT_ANNOUNCE_WIDGET_CONFIG,
  'toggle-slider': DEFAULT_TOGGLE_SLIDER_CONFIG,
  'power-button': DEFAULT_POWER_BUTTON_CONFIG,
  'image-widget': DEFAULT_IMAGE_WIDGET_CONFIG,
  'icon-widget': DEFAULT_ICON_WIDGET_CONFIG,
  'visual-box': DEFAULT_VISUAL_BOX_CONFIG,
  'light-source': DEFAULT_LIGHT_SOURCE_CONFIG,
  'vector-drawing-widget': DEFAULT_VECTOR_DRAWING_CONFIG,
  'slider-widget': DEFAULT_SLIDER_WIDGET_CONFIG,
  'media-player-widget': DEFAULT_MEDIA_PLAYER_CONFIG,
  'gauge-widget': DEFAULT_GAUGE_WIDGET_CONFIG,
  'weather-forecast-widget': DEFAULT_WEATHER_FORECAST_CONFIG,
  'digital-clock-widget': DEFAULT_DIGITAL_CLOCK_CONFIG,
  'digital-date-widget': DEFAULT_DIGITAL_DATE_CONFIG,
  'current-weather-icon-widget': DEFAULT_CURRENT_WEATHER_ICON_CONFIG,
  'sunrise-sunset-widget': DEFAULT_SUNRISE_SUNSET_CONFIG,
  'camera-stream-widget': DEFAULT_CAMERA_STREAM_CONFIG,
  'light-control-widget': DEFAULT_LIGHT_CONTROL_CONFIG,
  'local-media-widget': DEFAULT_LOCAL_MEDIA_CONFIG,
  'webrtc-widget': DEFAULT_WEBRTC_WIDGET_CONFIG,
  'thermostat-widget': DEFAULT_THERMOSTAT_CONFIG,
  'round-thermostat': DEFAULT_ROUND_THERMOSTAT_CONFIG,
  'current-and-forecast-weather-widget': DEFAULT_CURRENT_AND_FORECAST_CONFIG,
  'animated-weather-widget': DEFAULT_ANIMATED_WEATHER_CONFIG,
  // Presets: Add-list entries that add an existing type set up for one job.
  'dial-preset': DIAL_PRESET_CONFIG,
  'weather-sky-preset': WEATHER_SKY_PRESET_CONFIG,
  'radial-progress-widget': DEFAULT_RADIAL_PROGRESS_CONFIG,
  'radial-gauge-widget': DEFAULT_RADIAL_GAUGE_CONFIG,
  'linear-gauge-widget': DEFAULT_LINEAR_GAUGE_CONFIG,
  'trend-widget': DEFAULT_TREND_CONFIG,
  'breakdown-widget': DEFAULT_BREAKDOWN_CONFIG,
  'speaker-group-widget': DEFAULT_SPEAKER_GROUP_CONFIG,
  'music-browser-widget': DEFAULT_MUSIC_BROWSER_CONFIG,
  'status-grid-widget': DEFAULT_STATUS_GRID_CONFIG,
  'chart-widget': DEFAULT_CHART_CONFIG,
  'ha-history-line-chart-widget': DEFAULT_HA_HISTORY_LINE_CHART_CONFIG,
  'select-widget': DEFAULT_SELECT_WIDGET_CONFIG,
  'todo-list-widget': DEFAULT_TODO_LIST_CONFIG,
  'keypad-widget': DEFAULT_KEYPAD_CONFIG,
  'energy-flow-widget': DEFAULT_ENERGY_FLOW_CONFIG,
  'entity-table-widget': DEFAULT_ENTITY_TABLE_CONFIG,
  'button-widget': DEFAULT_BUTTON_WIDGET_CONFIG,
  'countdown-widget': DEFAULT_COUNTDOWN_CONFIG,
  'agenda-widget': DEFAULT_AGENDA_WIDGET_CONFIG,
  'analog-clock': DEFAULT_ANALOG_CLOCK_CONFIG,
  'ring-clock': DEFAULT_RING_CLOCK_CONFIG,
  'connection-monitor': DEFAULT_CONNECTION_MONITOR_CONFIG,
  'calendar-widget': DEFAULT_CALENDAR_WIDGET_CONFIG,
  'split-flap-display': DEFAULT_SPLIT_FLAP_CONFIG,
  'historical-ticker-widget': DEFAULT_HISTORICAL_TICKER_CONFIG,
  'notification-widget': DEFAULT_NOTIFICATION_WIDGET_CONFIG,
  'garage-door-widget': DEFAULT_GARAGE_DOOR_CONFIG,
  'media-preset': DEFAULT_MEDIA_PRESET_CONFIG,
  'multi-select-toggle': DEFAULT_MULTI_SELECT_TOGGLE_CONFIG,
  'placeholder-widget': DEFAULT_PLACEHOLDER_WIDGET_CONFIG,
  'stage-widget': DEFAULT_STAGE_WIDGET_CONFIG,
  'web-snippet': DEFAULT_WEB_SNIPPET_CONFIG,
  'color-light-widget': DEFAULT_COLOR_LIGHT_WIDGET_CONFIG,
  'color-picker-widget': DEFAULT_COLOR_PICKER_WIDGET_CONFIG,
  'insight-graph-widget': DEFAULT_INSIGHT_GRAPH_WIDGET_CONFIG,
  'flip-widget': DEFAULT_FLIP_WIDGET_CONFIG,
  'collection-widget': DEFAULT_COLLECTION_WIDGET_CONFIG,
  'curator-widget': DEFAULT_CURATOR_WIDGET_CONFIG,
  'smart-group-widget': DEFAULT_SMART_GROUP_CONFIG,
};



// Helper for friendly names (can be used by multiple property editors)
export function getFriendlyNameHelper(entityId: string | undefined, allEntities: Record<string, DisplayEntity>): string {
  if (!entityId) return 'Unknown Entity';
  const entity = allEntities[entityId];
  if (entity?.attributes?.friendly_name) {
    return entity.attributes.friendly_name;
  }
  if (typeof entityId !== 'string') return 'Unknown Entity';
  const parts = entityId.split('.');
  return parts.length > 1 ? parts.slice(1).join('.').replace(/_/g, ' ') : entityId;
}

export const formatAttributeName = (attrName: string) => {
  return attrName.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
};

export const getWidgetMinDimensions = (type?: WidgetConfig['type']): { minW: number, minH: number } => {
  let minW = MIN_WIDGET_WIDTH_PX;
  let minH = MIN_WIDGET_HEIGHT_PX;

  const sensibleMin = 20;
  const sensibleVisualMin = 5;

  switch (type) {
    case 'label-widget':
    case 'entity-value':
    case 'announce-widget':
    case 'digital-clock-widget':
    case 'digital-date-widget':
    case 'toggle-slider':
    case 'multi-select-toggle':
    case 'historical-ticker-widget':
      minW = 50;
      minH = 20;
      break;
    case 'curator-widget':
      minW = 120;
      minH = 48;
      break;
    case 'slider-widget':
      minW = 50;
      minH = 1;
      break;
    case 'power-button':
    case 'icon-widget':
    case 'radial-progress-widget':
    case 'radial-gauge-widget':
    case 'connection-monitor':
    case 'notification-widget':
      minW = 32;
      minH = 32;
      break;
    case 'linear-gauge-widget':
      minW = 60;
      minH = 20;
      break;
    case 'image-widget':
    case 'camera-stream-widget':
    case 'local-media-widget':
    case 'webrtc-widget':
    case 'garage-door':
    case 'vector-drawing-widget':
      minW = 50;
      minH = 50;
      break;
    case 'gauge-widget':
    case 'sunrise-sunset-widget':
    case 'analog-clock':
    case 'round-thermostat':
      minW = 80;
      minH = 80;
      break;
    case 'thermostat-widget':
      minW = 150;
      minH = 200;
      break;
    case 'animated-weather-widget':
      // The temperature clamps at 26px and the layout sheds everything else,
      // so it stays readable right down to a strip (see layout.ts).
      minW = 120;
      minH = 64;
      break;
    case 'chart-widget':
      minW = 60;
      minH = 30;
      break;
    case 'breakdown-widget':
      minW = 40;
      minH = 30;
      break;
    case 'status-grid-widget':
      minW = 40;
      minH = 24;
      break;
    case 'speaker-group-widget':
      minW = 140;
      minH = 60;
      break;
    case 'music-browser-widget':
      minW = 160;
      minH = 100;
      break;
    case 'trend-widget':
      minW = 30;
      minH = 12;
      break;
    case 'media-player-widget':
    case 'ha-history-line-chart-widget':
    case 'weather-forecast-widget':
    case 'current-and-forecast-weather-widget':
    case 'agenda-widget':
    case 'calendar-widget':
    case 'media-preset':
    case 'web-snippet':
    case 'insight-graph-widget':
      minW = 150;
      minH = 50;
      break;
    case 'button-widget':
      // Small enough for icon-only / page-arrow buttons.
      minW = 20;
      minH = 16;
      break;
    case 'visual-box':
    case 'label-visual-box-widget':
    case 'placeholder-widget':
    case 'stage-widget':
      minW = sensibleVisualMin;
      minH = sensibleVisualMin;
      break;
    case 'split-flap-display':
      minW = 100;
      minH = 50;
      break;
    default:
      minW = sensibleMin;
      minH = sensibleMin;
      break;
  }

  return { minW, minH };
};

export const getNestedValueFromPath = (entity: { state: any, attributes: any } | null, path?: string): any => {
  if (!entity) return undefined;
  return readEntityPath(entity, path === MAIN_STATE_DISPLAY_VALUE ? 'state' : path);
};

export const toCssVarSafeKey = (str: string) => {
  if (!str) return 'unknown';
  return str.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^[^a-zA-Z_]+/, (match) => `_${match}`);
};

// The comparison lives in the condition engine; re-exported for the many
// callers that import it from here (ticker items, countdown seconds, table
// rows, stage rules, placeholders, conditional navigation and visibility …).
export const evaluateCondition = evaluateConditionImpl;

export const AUTO_HIDE_ANIMATION_OPTIONS = [
  { value: 'fade', label: 'Fade Out' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-down', label: 'Slide Down' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
];

const getOrdinalSuffix = (n: number): string => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0] || "th";
};

/** Extra inputs some transforms need: the entity's unit (Time: bare numbers) and a ticking now (Time: since/until). */
export interface TransformContext {
  unitOfMeasurement?: string | null;
  nowMs?: number;
}

export const applyTransforms = (
  value: any,
  transforms: TransformConfig[] | undefined,
  allEntities: any,
  context?: TransformContext,
): string | { value: any; unit?: string } => {
  let finalValue: any = value;
  let finalUnit: string | undefined = undefined;

  if (transforms && transforms.length > 0) {
    transforms.forEach(transform => {
      if (finalValue === null || finalValue === undefined) return;

      if (transform.type === 'time') {
        // "00:20:20" → 20.3 min, or "1h 20m"; since/until measure a moment from now.
        const nowMs = context?.nowMs ?? Date.now();
        const unitHint = sourceUnitHint(transform.sourceUnit, context?.unitOfMeasurement);
        if (transform.outputUnit === 'auto-text' || transform.outputUnit === 'clock') {
          const ms = transform.mode === 'duration'
            ? parseDuration(finalValue, unitHint)
            : (() => { const at = parseInstant(finalValue); return at === null ? null : (transform.mode === 'since' ? nowMs - at : at - nowMs); })();
          if (ms !== null) { finalValue = transform.outputUnit === 'clock' ? formatClock(ms) : formatDurationCompact(ms); finalUnit = ''; }
        } else {
          const n = resolveTimeValue(transform.mode, finalValue, { unitHint, outputUnit: transform.outputUnit, nowMs });
          if (n !== null) { finalValue = Number(n.toFixed(transform.decimals ?? 1)); finalUnit = timeUnitAbbr(transform.outputUnit); }
        }
      } else if (transform.type === 'celsiusToFahrenheit') {
        const numericValue = parseFloat(String(finalValue));
        if (!isNaN(numericValue)) {
          finalValue = (numericValue * 9 / 5) + 32;
          finalUnit = '°F';
        }
      } else if (transform.type === 'fahrenheitToCelsius') {
        const numericValue = parseFloat(String(finalValue));
        if (!isNaN(numericValue)) {
          finalValue = (numericValue - 32) * 5 / 9;
          finalUnit = '°C';
        }
      } else if (transform.type === 'scale') {
        const numericValue = parseFloat(String(finalValue));
        if (!isNaN(numericValue)) {
          finalValue = numericValue * (transform.factor ?? 1) + (transform.offset ?? 0);
        }
      } else if (transform.type === 'percentage') {
        const numericValue = parseFloat(String(finalValue));
        if (!isNaN(numericValue)) {
          const max = transform.maxValue ?? 1;
          const pct = max === 0 ? 0 : (numericValue / max) * 100;
          const rounded = Number(pct.toFixed(transform.decimalPlaces ?? 0));
          finalValue = (transform.showSymbol ?? true) ? `${rounded}%` : rounded;
        }
      } else if (transform.type === 'round') {
        const numericValue = parseFloat(String(finalValue));
        if (!isNaN(numericValue)) {
          const decimalPlaces = transform.decimalPlaces ?? 0;
          finalValue = Number(numericValue.toFixed(decimalPlaces));
        }
      } else if (transform.type === 'dateFormat' && transform.outputFormat) {
        let valueAsString = String(finalValue);
        // A T between date and time, or the space Home Assistant's calendars and date helpers write; seconds may be left out.
        const isoDateRegex = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::\d{2})?)?/;
        const match = valueAsString.match(isoDateRegex);
        if (match) {
          const matchedDateString = match[0];
          try {
            const date = new Date(matchedDateString.replace(' ', 'T'));
            if (!isNaN(date.getTime())) {
              const formattedDate = format(date, transform.outputFormat);
              if (transform.dateFormatOnlyMatch) {
                finalValue = formattedDate;
              } else {
                finalValue = valueAsString.replace(matchedDateString, formattedDate);
              }
            }
          } catch (e) { console.error(`Error formatting date:`, e); }
        }
      } else if (transform.type === 'caseTransform') {
        let valueAsString = String(finalValue);
        switch (transform.caseType) {
          case 'uppercase': finalValue = valueAsString.toUpperCase(); break;
          case 'lowercase': finalValue = valueAsString.toLowerCase(); break;
          case 'titlecase': finalValue = valueAsString.toLowerCase().replace(/\b\w/g, char => char.toUpperCase()); break;
          case 'sentencecase': finalValue = valueAsString.toLowerCase().replace(/(^\w{1})|(\.\s*\w{1})/g, char => char.toUpperCase()); break;
        }
      } else if (transform.type === 'replace') {
        const { find, replace, occurrence } = transform;
        let valueAsString = String(finalValue);
        if (find) {
          if (occurrence === 'all') { finalValue = valueAsString.replaceAll(find, replace); }
          else if (occurrence === 'first') { finalValue = valueAsString.replace(find, replace); }
          else if (occurrence === 'last') {
            const lastIndex = valueAsString.lastIndexOf(find);
            if (lastIndex !== -1) { finalValue = valueAsString.substring(0, lastIndex) + replace + valueAsString.substring(lastIndex + find.length); }
          }
        }
      } else if (transform.type === 'concatenate') {
        // Concat sources may be `pair:<id>` virtual devices — resolve to the
        // live entity so media_artist/media_title etc. read correctly.
        const pairs = useMediaPairsStore.getState().pairs;
        const resolveConcatId = (id?: string): string | undefined =>
          id && id.startsWith('pair:') ? (resolveMediaRef(id, allEntities, pairs)?.entityId ?? id) : id;
        const prefixId = resolveConcatId(transform.prefixEntityId);
        const suffixId = resolveConcatId(transform.suffixEntityId);
        let prefix = prefixId ? String(getNestedValueFromPath(allEntities[prefixId] ?? null, transform.prefixAttributePath || 'state') ?? '') : (transform.prefixText || '');
        let suffix = suffixId ? String(getNestedValueFromPath(allEntities[suffixId] ?? null, transform.suffixAttributePath || 'state') ?? '') : (transform.suffixText || '');
        finalValue = `${prefix}${finalValue}${suffix}`;
      } else if (transform.type === 'ordinalize') {
        let valueAsString = String(finalValue);
        const { occurrence } = transform;
        const replacer = (match: string): string => { const num = parseInt(match, 10); if (isNaN(num)) return match; return `${num}${getOrdinalSuffix(num)}`; };
        if (occurrence === 'first') { finalValue = valueAsString.replace(/(\d+)/, replacer); }
        else if (occurrence === 'last') { const matches = [...valueAsString.matchAll(/(\d+)/g)]; if (matches.length > 0) { const lastMatch = matches[matches.length - 1]; const ordinal = `${lastMatch[0]}${getOrdinalSuffix(parseInt(lastMatch[0], 10))}`; const index = lastMatch.index!; finalValue = valueAsString.substring(0, index) + ordinal + valueAsString.substring(index + lastMatch[0].length); } }
        else { finalValue = valueAsString.replace(/(\d+)/g, replacer); }
      }
    });
  }

  if (finalUnit !== undefined) {
    return { value: finalValue, unit: finalUnit };
  }
  return String(finalValue);
};
















