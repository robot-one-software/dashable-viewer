'use client';

// Energy Flow — the showpiece. Solar / Grid / Battery / Home as glowing glass
// nodes with energy pulsing between them along curved paths: dot speed tracks
// real watts, colors follow the source, the battery wears its charge as a
// ring, and the layout adapts to whatever the home actually has (grid-only,
// solar, solar+battery). Pure SVG + SMIL — no JS animation loops, kiosk-cheap,
// identical in the cloud app and the HA panel.
//
// Data layer tolerates real-world HA installs: one signed grid entity or an
// import/export pair, invert flags for integrations with flipped signs, and
// per-entity W/kW auto-detection from unit_of_measurement.

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';

interface EnergyFlowWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

/** Read an entity as watts, honouring its unit (kW → ×1000). */
const readWatts = (ent: any): number | null => {
  if (!ent) return null;
  const v = parseFloat(ent.state);
  if (Number.isNaN(v)) return null;
  const unit = String(ent.attributes?.unit_of_measurement || '').toLowerCase();
  if (unit === 'kw') return v * 1000;
  return v; // W (or unitless — assume W)
};

const fmtPower = (w: number): string =>
  Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(1)} kW` : `${Math.round(w)} W`;

const fmtEnergy = (ent: any): string | null => {
  if (!ent) return null;
  const v = parseFloat(ent.state);
  if (Number.isNaN(v)) return null;
  const unit = String(ent.attributes?.unit_of_measurement || 'kWh');
  return `${v.toFixed(1)} ${unit}`;
};

/** Watts → seconds per path traversal, RELATIVE to the system's configured
 * max power: a trickle crawls, full tilt sprints — meaningful for any home. */
const flowDur = (watts: number, maxWatts: number, speedScale: number): number => {
  const frac = Math.min(1, Math.max(0.015, watts / Math.max(500, maxWatts)));
  const base = 1.0 + 7.5 * Math.pow(1 - frac, 1.6); // ~8.5s near idle → ~1s at max
  return Math.min(10, Math.max(0.8, base / speedScale));
};

// Node icon glyphs (simple inline paths, 24×24 box, drawn at node centers).
const ICONS = {
  sun: 'M12 4V2M12 22v-2M4 12H2m20 0h-2M5.6 5.6 4.2 4.2m15.6 15.6-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  grid: 'M6 21 10 3h4l4 18M7.5 15h9M8.6 9.5h6.8M3 21h18',
  battery: 'M9 3h6M7 6h10a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  home: 'M3 11 12 3l9 8M6 10v10h12V10M10 20v-6h4v6',
};

export const EnergyFlowWidget: React.FC<EnergyFlowWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { activeConnectionDetails } = useHomeAssistant();
  const connId = widget.haConnectionId || activeConnectionDetails?.id;

  // Narrow subscription: only the configured entities re-render this widget.
  const ids = [
    widget.energyGridPowerEntity, widget.energyGridImportEntity, widget.energyGridExportEntity,
    widget.energySolarPowerEntity, widget.energyBatteryPowerEntity, widget.energyBatterySocEntity,
    widget.energyHomePowerEntity, widget.energySolarTodayEntity, widget.energyImportTodayEntity,
    widget.energyExportTodayEntity, widget.energyCostTodayEntity,
  ];
  const ents = useEntityStore(state => {
    const map = connId ? state.entitiesByConnection.get(connId) : undefined;
    return ids.map(id => (id && map ? map[id] : undefined));
  }, (a, b) => a.length === b.length && a.every((v, i) => v === b[i]));
  const [gridEnt, importEnt, exportEnt, solarEnt, battEnt, socEnt, homeEnt, solarDayEnt, importDayEnt, exportDayEnt, costEnt] = ents;

  const flows = useMemo(() => {
    // Normalize everything to non-negative W per direction.
    let gridImport = 0, gridExport = 0;
    if (widget.energyGridImportEntity || widget.energyGridExportEntity) {
      gridImport = Math.max(0, readWatts(importEnt) ?? 0);
      gridExport = Math.max(0, readWatts(exportEnt) ?? 0);
    } else {
      let g = readWatts(gridEnt) ?? 0;
      if (widget.energyGridInvert) g = -g;
      gridImport = Math.max(0, g);
      gridExport = Math.max(0, -g);
    }
    const solar = Math.max(0, readWatts(solarEnt) ?? 0);
    let b = readWatts(battEnt) ?? 0;
    if (widget.energyBatteryInvert) b = -b;
    const battDischarge = Math.max(0, b);
    const battCharge = Math.max(0, -b);

    const homeMeasured = readWatts(homeEnt);
    const home = homeMeasured !== null
      ? Math.max(0, homeMeasured)
      : Math.max(0, solar + gridImport + battDischarge - gridExport - battCharge);

    // Allocate flows (standard approximation used by energy cards).
    const solarToBattery = Math.min(solar, battCharge);
    const solarToGrid = Math.min(Math.max(0, solar - solarToBattery), gridExport);
    const solarToHome = Math.max(0, solar - solarToBattery - solarToGrid);
    const batteryToGrid = Math.max(0, gridExport - solarToGrid);
    const batteryToHome = Math.max(0, battDischarge - batteryToGrid);
    const gridToBattery = Math.max(0, battCharge - solarToBattery);
    const gridToHome = Math.max(0, gridImport - gridToBattery);

    return { gridImport, gridExport, solar, battDischarge, battCharge, home, solarToBattery, solarToGrid, solarToHome, batteryToGrid, batteryToHome, gridToBattery, gridToHome };
  }, [gridEnt, importEnt, exportEnt, solarEnt, battEnt, homeEnt, widget.energyGridInvert, widget.energyBatteryInvert, widget.energyGridImportEntity, widget.energyGridExportEntity]);

  const soc = socEnt ? Math.max(0, Math.min(100, parseFloat(socEnt.state))) : null;

  const hasSolar = !!widget.energySolarPowerEntity;
  const hasBattery = !!widget.energyBatteryPowerEntity;
  const hasGrid = !!(widget.energyGridPowerEntity || widget.energyGridImportEntity || widget.energyGridExportEntity);
  const configured = hasSolar || hasBattery || hasGrid;

  const cSolar = widget.energySolarColor || '#fbbf24';
  const cGrid = widget.energyGridColor || '#38bdf8';
  const cBatt = widget.energyBatteryColor || '#34d399';
  const cHome = widget.energyHomeColor || '#a78bfa';
  const speedScale = Math.max(0.25, ((widget.energyFlowSpeed ?? 50) / 50));
  const maxWatts = (widget.energyMaxPowerKw ?? 10) * 1000;
  const valueFontSize = widget.fontSize ?? 11;
  const valueFontWeight = widget.fontWeight || '600';
  const showLabels = widget.energyShowLabels !== false;
  const uid = widget.id.replace(/[^a-zA-Z0-9_-]/g, '');

  // ---- layout: the viewBox height adapts to which nodes exist, so a
  // grid-only widget is a compact wide strip (big circles, no dead space)
  // instead of a small diagram floating in a tall empty box ----
  const R = 33;
  let vbH = 300;
  const nodes = {
    solar: { x: 200, y: 52 },
    grid: { x: 62, y: 150 },
    home: { x: 338, y: 150 },
    battery: { x: 200, y: 248 },
  };
  if (hasSolar && !hasBattery) {
    vbH = 232; nodes.grid.y = 168; nodes.home.y = 168;
  } else if (!hasSolar && hasBattery) {
    vbH = 232; nodes.grid.y = 64; nodes.home.y = 64; nodes.battery.y = 180;
  } else if (!hasSolar && !hasBattery) {
    vbH = 148; nodes.grid.x = 100; nodes.grid.y = 74; nodes.home.x = 300; nodes.home.y = 74;
  }

  const curve = (a: { x: number; y: number }, b: { x: number; y: number }, bend: number): string => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / len, ny = dx / len; // normal
    // trim ends so paths start/stop at node rims
    const ax = a.x + (dx / len) * R, ay = a.y + (dy / len) * R;
    const bx = b.x - (dx / len) * R, by = b.y - (dy / len) * R;
    return `M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${(mx + nx * bend).toFixed(1)} ${(my + ny * bend).toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  };

  type Flow = { id: string; d: string; watts: number; color: string };
  const flowDefs: Flow[] = [];
  if (hasSolar && flows.solarToHome > 5) flowDefs.push({ id: 'sh', d: curve(nodes.solar, nodes.home, -34), watts: flows.solarToHome, color: cSolar });
  if (hasSolar && hasGrid && flows.solarToGrid > 5) flowDefs.push({ id: 'sg', d: curve(nodes.solar, nodes.grid, 34), watts: flows.solarToGrid, color: cSolar });
  if (hasSolar && hasBattery && flows.solarToBattery > 5) flowDefs.push({ id: 'sb', d: curve(nodes.solar, nodes.battery, 0), watts: flows.solarToBattery, color: cSolar });
  if (hasGrid && flows.gridToHome > 5) flowDefs.push({ id: 'gh', d: curve(nodes.grid, nodes.home, hasSolar || hasBattery ? 0 : 0), watts: flows.gridToHome, color: cGrid });
  if (hasGrid && hasBattery && flows.gridToBattery > 5) flowDefs.push({ id: 'gb', d: curve(nodes.grid, nodes.battery, -30), watts: flows.gridToBattery, color: cGrid });
  if (hasBattery && flows.batteryToHome > 5) flowDefs.push({ id: 'bh', d: curve(nodes.battery, nodes.home, -30), watts: flows.batteryToHome, color: cBatt });
  if (hasBattery && hasGrid && flows.batteryToGrid > 5) flowDefs.push({ id: 'bg', d: curve(nodes.battery, nodes.grid, 30), watts: flows.batteryToGrid, color: cBatt });
  if (hasGrid && flows.gridExport > 5 && flows.solarToGrid > 5) {
    // solar export path already drawn above (sg); nothing extra
  }

  // Idle (near-zero) connections still show as faint tracks so the shape reads.
  const idleTracks: string[] = [];
  if (hasSolar) { idleTracks.push(curve(nodes.solar, nodes.home, -34)); if (hasGrid) idleTracks.push(curve(nodes.solar, nodes.grid, 34)); if (hasBattery) idleTracks.push(curve(nodes.solar, nodes.battery, 0)); }
  if (hasGrid) idleTracks.push(curve(nodes.grid, nodes.home, 0));
  if (hasBattery) { idleTracks.push(curve(nodes.battery, nodes.home, -30)); if (hasGrid) idleTracks.push(curve(nodes.grid, nodes.battery, -30)); }

  const renderNode = (key: 'solar' | 'grid' | 'battery' | 'home', color: string, icon: string, value: string, sub?: string | null) => {
    const n = nodes[key];
    const active = key === 'home' ? flows.home > 5
      : key === 'solar' ? flows.solar > 5
      : key === 'grid' ? (flows.gridImport > 5 || flows.gridExport > 5)
      : (flows.battDischarge > 5 || flows.battCharge > 5);
    return (
      <g key={key}>
        {/* glass disc + glow ring */}
        <circle cx={n.x} cy={n.y} r={R} fill="rgba(255,255,255,0.05)" stroke={color} strokeWidth={2} opacity={active ? 1 : 0.45}
          style={active ? { filter: `drop-shadow(0 0 6px ${color})` } : undefined} />
        {key === 'battery' && soc !== null && (
          <circle cx={n.x} cy={n.y} r={R + 4.5} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" opacity={0.9}
            strokeDasharray={`${(soc / 100) * 2 * Math.PI * (R + 4.5)} ${2 * Math.PI * (R + 4.5)}`}
            transform={`rotate(-90 ${n.x} ${n.y})`} />
        )}
        <g transform={`translate(${n.x - 10.2} ${n.y - (showLabels ? 25 : 10.2)}) scale(0.85)`} opacity={active ? 1 : 0.5}>
          <path d={ICONS[icon as keyof typeof ICONS]} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </g>
        {showLabels && (
          <text x={n.x} y={n.y + 4 + valueFontSize * 0.7} textAnchor="middle" fill="hsl(var(--foreground))" fontSize={valueFontSize} fontWeight={valueFontWeight} fontFamily={widget.fontFamily || 'Inter'} opacity={active ? 1 : 0.5}>
            {value}
          </text>
        )}
        {showLabels && sub && (
          <text x={n.x} y={n.y + 6 + valueFontSize * 1.75} textAnchor="middle" fill="hsl(var(--foreground))" fontSize={Math.max(7, valueFontSize * 0.72)} opacity={0.55} fontFamily={widget.fontFamily || 'Inter'}>
            {sub}
          </text>
        )}
      </g>
    );
  };

  const totals: Array<{ label: string; value: string; color: string }> = [];
  if (widget.energyShowTotals !== false) {
    const s = fmtEnergy(solarDayEnt); if (s) totals.push({ label: '☀', value: s, color: cSolar });
    const imp = fmtEnergy(importDayEnt); if (imp) totals.push({ label: '↓', value: imp, color: cGrid });
    const exp = fmtEnergy(exportDayEnt); if (exp) totals.push({ label: '↑', value: exp, color: cBatt });
    if (costEnt && !Number.isNaN(parseFloat(costEnt.state))) {
      totals.push({ label: widget.energyCurrencySymbol || '$', value: parseFloat(costEnt.state).toFixed(2), color: cHome });
    }
  }

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget overflow-hidden flex flex-col',
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
      )}
      style={{
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${widget.width}px`,
        height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg)`,
        backgroundColor: widget.transparentBackground ? 'transparent' : (widget.backgroundColor || 'hsl(var(--card))'),
        borderRadius: `${widget.borderRadiusTopLeft ?? 14}px ${widget.borderRadiusTopRight ?? 14}px ${widget.borderRadiusBottomRight ?? 14}px ${widget.borderRadiusBottomLeft ?? 14}px`,
      }}
    >
      {!configured ? (
        <div className="flex h-full items-center justify-center p-3 text-xs text-destructive"><AlertTriangle size={13} className="mr-1 shrink-0" />Configure grid / solar / battery power entities</div>
      ) : (
        <>
          <svg className="min-h-0 w-full flex-1" viewBox={`0 0 400 ${vbH}`} preserveAspectRatio="xMidYMid meet">
            {/* faint idle tracks */}
            {idleTracks.map((d, i) => (
              <path key={`t-${i}`} d={d} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth={2} strokeLinecap="round" />
            ))}
            {/* live flows: lit path + pulsing dots */}
            {flowDefs.map(f => {
              const dur = flowDur(f.watts, maxWatts, speedScale).toFixed(2);
              return (
                <g key={f.id}>
                  <path id={`${uid}-${f.id}`} d={f.d} fill="none" stroke={f.color} strokeOpacity={0.35} strokeWidth={2.5} strokeLinecap="round" />
                  {[0, 0.5].map(off => (
                    <circle key={off} r={3.4} fill={f.color} style={{ filter: `drop-shadow(0 0 4px ${f.color})` }}>
                      <animateMotion dur={`${dur}s`} begin={`${(-parseFloat(dur) * off).toFixed(2)}s`} repeatCount="indefinite">
                        <mpath href={`#${uid}-${f.id}`} />
                      </animateMotion>
                    </circle>
                  ))}
                </g>
              );
            })}
            {hasSolar && renderNode('solar', cSolar, 'sun', fmtPower(flows.solar))}
            {hasGrid && renderNode('grid', cGrid, 'grid',
              flows.gridExport > 5 ? fmtPower(flows.gridExport) : fmtPower(flows.gridImport),
              flows.gridExport > 5 ? 'export' : (flows.gridImport > 5 ? 'import' : null))}
            {renderNode('home', cHome, 'home', fmtPower(flows.home))}
            {hasBattery && renderNode('battery', cBatt, 'battery',
              flows.battCharge > 5 ? fmtPower(flows.battCharge) : fmtPower(flows.battDischarge),
              soc !== null ? `${Math.round(soc)}%${flows.battCharge > 5 ? ' ⇡' : flows.battDischarge > 5 ? ' ⇣' : ''}` : (flows.battCharge > 5 ? 'charging' : flows.battDischarge > 5 ? 'discharging' : null))}
          </svg>
          {totals.length > 0 && (
            <div className="flex shrink-0 items-center justify-center gap-3 border-t border-white/10 px-2 py-1.5" style={{ fontFamily: widget.fontFamily || 'Inter' }}>
              {totals.map((t, i) => (
                <span key={i} className="flex items-center gap-1 text-[11px]" style={{ color: 'hsl(var(--foreground))' }}>
                  <span style={{ color: t.color, fontWeight: 700 }}>{t.label}</span>
                  <span className="opacity-85">{t.value}</span>
                </span>
              ))}
            </div>
          )}
        </>
      )}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
