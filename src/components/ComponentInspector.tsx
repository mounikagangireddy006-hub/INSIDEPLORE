import React from 'react';
import { Eye, EyeOff, Link2, Layers } from 'lucide-react';
import type { DiscoveredComponent } from '../types/insidex';

interface ComponentInspectorProps {
  components: DiscoveredComponent[];
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
  hiddenComponentIds: Set<string>;
  onToggleVisibility: (id: string) => void;
  onShowAllComponents: () => void;
}

const EVIDENCE_LABELS: Record<
  DiscoveredComponent['evidenceType'],
  { label: string; textClass: string }
> = {
  visible_in_image: {
    label: 'Visible in uploaded image',
    textClass: 'text-emerald-400',
  },
  reference_knowledge: {
    label: 'Identified via reference knowledge',
    textClass: 'text-cyan-400',
  },
  conceptual_estimate: {
    label: 'Conceptual / estimated',
    textClass: 'text-amber-400',
  },
  unknown: {
    label: 'Unknown / unverified',
    textClass: 'text-slate-400',
  },
};

export const ComponentInspector: React.FC<ComponentInspectorProps> = ({
  components,
  selectedComponentId,
  onSelectComponent,
  hiddenComponentIds,
  onToggleVisibility,
  onShowAllComponents,
}) => {
  const selected =
    components.find((c) => c.id === selectedComponentId) || components[0] || null;

  return (
    <section
      id="components-section"
      aria-label="Component Hierarchy and Inspector"
      className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            02. Discovered Component Hierarchy
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {components.length} components mapped · Select any part to synchronize 2D/3D views
          </p>
        </div>
        {hiddenComponentIds.size > 0 && (
          <button
            type="button"
            onClick={onShowAllComponents}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-300 bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-800/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Show All ({hiddenComponentIds.size} hidden)
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-4">
        {/* Component List */}
        <div className="lg:col-span-5 flex flex-col gap-1.5 max-h-[420px] overflow-y-auto pr-1">
          {components.map((comp, idx) => {
            const isSelected = selected?.id === comp.id;
            const isHidden = hiddenComponentIds.has(comp.id);
            const ev = EVIDENCE_LABELS[comp.evidenceType];

            return (
              <div
                key={comp.id}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors ${
                  isSelected
                    ? 'bg-cyan-950/35 border-cyan-500/60'
                    : 'bg-[#080B12]/70 border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectComponent(comp.id)}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono tabular-nums text-cyan-400 shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {comp.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 pl-6">
                    <span className={ev.textClass}>{ev.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{comp.importance}</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleVisibility(comp.id)}
                  title={isHidden ? `Show ${comp.name}` : `Hide ${comp.name}`}
                  aria-label={isHidden ? `Show ${comp.name}` : `Hide ${comp.name}`}
                  className="p-2 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors shrink-0 cursor-pointer"
                >
                  {isHidden ? <EyeOff className="w-4 h-4 text-slate-500" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            );
          })}
        </div>

        {/* Selected Component Detail Sheet */}
        <div className="lg:col-span-7 bg-[#080B12]/80 border border-slate-800 rounded-xl p-4 sm:p-5">
          {selected ? (
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-800/80">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-semibold text-slate-100">{selected.name}</h3>
                  <span className="text-xs font-mono text-slate-400">
                    ID: {selected.id}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                  <span className={EVIDENCE_LABELS[selected.evidenceType].textClass}>
                    {EVIDENCE_LABELS[selected.evidenceType].label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Importance: {selected.importance}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected.positionLocation}</span>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-400 mb-1">Description & Function</div>
                <p className="text-sm text-slate-200 leading-relaxed">{selected.description}</p>
                {selected.functionRole && (
                  <p className="text-sm text-slate-300 leading-relaxed mt-1.5">
                    {selected.functionRole}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800/70">
                <div>
                  <div className="text-xs font-medium text-slate-400 mb-1">Working Principle</div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selected.workingPrinciple || 'Structural or supporting role within assembly.'}
                  </p>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-400 mb-1">Materials</div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selected.materials.length > 0
                      ? selected.materials.join(', ')
                      : 'Material not identifiable from image alone'}
                  </p>
                </div>
              </div>

              {selected.connections.length > 0 && (
                <div className="pt-2 border-t border-slate-800/70">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-2">
                    <Link2 className="w-3.5 h-3.5 text-cyan-400" />
                    Connected Components
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selected.connections.map((conn, i) => {
                      const target = components.find(
                        (c) =>
                          c.id !== selected.id &&
                          (c.id.toLowerCase() === conn.toLowerCase() ||
                            c.name.toLowerCase().includes(conn.toLowerCase()) ||
                            conn.toLowerCase().includes(c.name.toLowerCase())),
                      );
                      return target ? (
                        <button
                          key={`${conn}-${i}`}
                          type="button"
                          onClick={() => onSelectComponent(target.id)}
                          className="text-xs font-medium text-cyan-300 bg-cyan-950/35 hover:bg-cyan-900/50 border border-cyan-800/50 rounded-md px-2.5 py-1 transition-colors cursor-pointer"
                        >
                          {target.name}
                        </button>
                      ) : (
                        <span
                          key={`${conn}-${i}`}
                          className="text-xs text-slate-300 border border-slate-800 rounded-md px-2.5 py-1"
                        >
                          {conn}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full py-12 text-center text-slate-400">
              <Layers className="w-6 h-6 mb-2 text-slate-500" />
              <p className="text-sm">Select a component from the hierarchy to inspect details.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
