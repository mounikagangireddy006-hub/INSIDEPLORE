import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import type { ObjectAnalysisResult } from '../types/insidex';

const LazyAnimationEngine3D = lazy(() =>
  import('./AnimationEngine3D').then((m) => ({ default: m.AnimationEngine3D })),
);

interface AssemblyStudioProps {
  analysis: ObjectAnalysisResult;
  imageHash?: string;
  onStepVisualSync: (componentId: string, explodeFactor: number) => void;
}

export const AssemblyStudio: React.FC<AssemblyStudioProps> = ({
  analysis,
  imageHash,
  onStepVisualSync,
}) => {
  return (
    <Suspense
      fallback={
        <section
          id="assembly-section"
          className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-8 text-center"
        >
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto mb-2" />
          <div className="text-xs text-slate-400">
            Initializing Interactive 3D Assembly & Disassembly Animation Engine…
          </div>
        </section>
      }
    >
      <LazyAnimationEngine3D
        analysis={analysis}
        imageHash={imageHash}
        onStepVisualSync={onStepVisualSync}
      />
    </Suspense>
  );
};
