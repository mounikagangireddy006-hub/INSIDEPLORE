import React, { useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Layers } from 'lucide-react';
import type { DiscoveredComponent, ObjectAnalysisResult } from '../types/insidex';

interface Viewer2DProps {
  analysis: ObjectAnalysisResult;
  selectedComponentId: string | null;
  onSelectComponent: (componentId: string) => void;
  explodeFactor: number;
  onExplodeChange: (value: number) => void;
  hiddenComponentIds: Set<string>;
  activeStepComponentId?: string | null;
}

const EVIDENCE_STROKE: Record<DiscoveredComponent['evidenceType'], string> = {
  visible_in_image: '#10B981',
  reference_knowledge: '#06B6D4',
  conceptual_estimate: '#F59E0B',
  unknown: '#94A3B8',
};

export const Viewer2D: React.FC<Viewer2DProps> = ({
  analysis,
  selectedComponentId,
  onSelectComponent,
  explodeFactor,
  onExplodeChange,
  hiddenComponentIds,
  activeStepComponentId,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Compute exploded positions in normalized 0..100 SVG coordinate space
  const positionedComponents = useMemo(() => {
    return analysis.components.map((comp) => {
      const baseX = comp.visualLayout.x2d;
      const baseY = comp.visualLayout.y2d;
      const dx = baseX - 50;
      const dy = baseY - 50;
      const dist = Math.hypot(dx, dy) || 1;
      const push = explodeFactor * 18;
      const x = Math.max(10, Math.min(90, baseX + (dx / dist) * push));
      const y = Math.max(12, Math.min(88, baseY + (dy / dist) * push));
      return { comp, x, y };
    });
  }, [analysis.components, explodeFactor]);

  // Build connection edges between components
  const connectionEdges = useMemo(() => {
    const edges: Array<{ fromId: string; toId: string; x1: number; y1: number; x2: number; y2: number }> = [];
    const seen = new Set<string>();

    for (const item of positionedComponents) {
      if (hiddenComponentIds.has(item.comp.id)) continue;
      for (const connTarget of item.comp.connections) {
        const lower = connTarget.toLowerCase();
        const match = positionedComponents.find(
          (other) =>
            other.comp.id !== item.comp.id &&
            !hiddenComponentIds.has(other.comp.id) &&
            (other.comp.id.toLowerCase() === lower ||
              other.comp.name.toLowerCase().includes(lower) ||
              lower.includes(other.comp.name.toLowerCase())),
        );
        if (match) {
          const pairKey = [item.comp.id, match.comp.id].sort().join('--');
          if (!seen.has(pairKey)) {
            seen.add(pairKey);
            edges.push({
              fromId: item.comp.id,
              toId: match.comp.id,
              x1: item.x,
              y1: item.y,
              x2: match.x,
              y2: match.y,
            });
          }
        }
      }
    }
    return edges;
  }, [positionedComponents, hiddenComponentIds]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-node-id]')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    setZoom((z) => Math.max(0.6, Math.min(2.8, Number((z * factor).toFixed(2)))));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="relative w-full h-[460px] sm:h-[520px] bg-[#080B12] rounded-xl border border-slate-800 overflow-hidden select-none">
      {/* Top-Left Conceptual Diagram Label */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none">
        <div className="bg-[#0F1420]/95 border border-slate-800 rounded-lg px-3 py-1.5">
          <div className="text-[11px] font-medium text-cyan-400">
            Conceptual 2D Schematic · {analysis.objectName}
          </div>
          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
            <span className="text-emerald-400">● Visible</span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-400">● Reference</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-400">● Estimated</span>
          </div>
        </div>
      </div>

      {/* Top-Right Zoom & Reset Controls */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5 bg-[#0F1420]/95 border border-slate-800 rounded-lg p-1">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.8, Number((z + 0.2).toFixed(2))))}
          title="Zoom in"
          aria-label="Zoom in 2D schematic"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <span className="text-xs font-mono tabular-nums text-slate-400 px-1">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
          title="Zoom out"
          aria-label="Zoom out 2D schematic"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={resetView}
          title="Reset 2D pan and zoom"
          aria-label="Reset 2D pan and zoom"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Interactive SVG Canvas */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      >
        <defs>
          <pattern id="insidex-grid" width="5" height="5" patternUnits="userSpaceOnUse">
            <path
              d="M 5 0 L 0 0 0 5"
              fill="none"
              stroke="rgba(148, 163, 184, 0.08)"
              strokeWidth="0.15"
            />
          </pattern>
        </defs>

        <rect width="100" height="100" fill="url(#insidex-grid)" />

        <g
          style={{
            transform: `translate(${pan.x / 6}px, ${pan.y / 6}px) scale(${zoom})`,
            transformOrigin: '50px 50px',
          }}
        >
          {/* Connection lines */}
          {connectionEdges.map((edge) => {
            const isHighlighted =
              selectedComponentId === edge.fromId || selectedComponentId === edge.toId;
            return (
              <line
                key={`${edge.fromId}-${edge.toId}`}
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke={isHighlighted ? '#06B6D4' : 'rgba(148, 163, 184, 0.3)'}
                strokeWidth={isHighlighted ? 0.55 : 0.3}
                strokeDasharray={isHighlighted ? undefined : '1 0.8'}
              />
            );
          })}

          {/* Component Nodes */}
          {positionedComponents.map(({ comp, x, y }, index) => {
            if (hiddenComponentIds.has(comp.id)) return null;
            const isSelected = comp.id === selectedComponentId;
            const isStepActive = comp.id === activeStepComponentId;
            const w = Math.max(10, Math.min(26, comp.visualLayout.width2d));
            const h = Math.max(6.5, Math.min(14, comp.visualLayout.height2d));
            const accentStroke = isSelected
              ? '#06B6D4'
              : isStepActive
                ? '#F59E0B'
                : EVIDENCE_STROKE[comp.evidenceType];

            return (
              <g
                key={comp.id}
                data-node-id={comp.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectComponent(comp.id);
                }}
                className="cursor-pointer"
              >
                {/* Bounding node card */}
                <rect
                  x={x - w / 2}
                  y={y - h / 2}
                  width={w}
                  height={h}
                  rx={1.4}
                  fill={isSelected ? '#16243A' : '#0F172A'}
                  fillOpacity={0.92}
                  stroke={accentStroke}
                  strokeWidth={isSelected || isStepActive ? 0.65 : 0.35}
                />

                {/* Number badge */}
                <circle
                  cx={x - w / 2 + 1.8}
                  cy={y - h / 2 + 1.8}
                  r={1.5}
                  fill={accentStroke}
                />
                <text
                  x={x - w / 2 + 1.8}
                  y={y - h / 2 + 2.2}
                  textAnchor="middle"
                  fontSize="1.6"
                  fontWeight="700"
                  fill="#080B12"
                >
                  {index + 1}
                </text>

                {/* Component Label */}
                <text
                  x={x}
                  y={y + 0.8}
                  textAnchor="middle"
                  fontSize="2.1"
                  fontWeight={isSelected ? '600' : '500'}
                  fill={isSelected ? '#E0F2FE' : '#E2E8F0'}
                >
                  {comp.name.length > 18 ? `${comp.name.slice(0, 16)}…` : comp.name}
                </text>

                {/* External/Internal indicator text */}
                <text
                  x={x}
                  y={y + h / 2 - 1.1}
                  textAnchor="middle"
                  fontSize="1.4"
                  fill="#94A3B8"
                >
                  {comp.visualLayout.isExternal ? 'External' : 'Internal'}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Bottom Exploded Slider Bar */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(420px,92%)] bg-[#0F1420]/95 border border-slate-800 rounded-lg px-3.5 py-2 flex items-center gap-3">
        <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
        <label htmlFor="explode-2d" className="text-xs font-medium text-slate-300 whitespace-nowrap">
          Explode 2D
        </label>
        <input
          id="explode-2d"
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={explodeFactor}
          onChange={(e) => onExplodeChange(Number(e.target.value))}
          className="flex-1 accent-cyan-400 cursor-pointer"
        />
        <span className="text-xs font-mono tabular-nums text-cyan-400 w-10 text-right">
          {Math.round(explodeFactor * 100)}%
        </span>
      </div>
    </div>
  );
};
