import React, { useState } from 'react';
import {
  Send,
  AlertTriangle,
  Loader2,
  MessageSquare,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  DiscoveredComponent,
  ExplanationLevel,
  ObjectAnalysisResult,
  QAMessage,
  UserHints,
} from '../types/insidex';
import { askContextualQuestion } from '../services/analysisApi';

interface ExplanationsPanelProps {
  analysis: ObjectAnalysisResult;
  selectedComponent: DiscoveredComponent | null;
  onReanalyzeWithHints: (hints: UserHints) => void;
  isReanalyzing: boolean;
}

export const ExplanationsPanel: React.FC<ExplanationsPanelProps> = ({
  analysis,
  selectedComponent,
  onReanalyzeWithHints,
  isReanalyzing,
}) => {
  const [level, setLevel] = useState<ExplanationLevel>('beginner');
  const [messages, setMessages] = useState<QAMessage[]>([]);
  const [inputQuestion, setInputQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  // Blurry / uncertain user hints form
  const [hintObjectName, setHintObjectName] = useState('');
  const [hintModelNumber, setHintModelNumber] = useState('');
  const [hintNotes, setHintNotes] = useState('');

  // Reset Q&A history whenever a new object is analyzed
  React.useEffect(() => {
    setMessages([]);
    setAskError(null);
    setHintObjectName('');
    setHintModelNumber('');
    setHintNotes('');
  }, [analysis]);

  const quickQuestions = [
    'What is this object?',
    'What is inside it?',
    'How does it work?',
    selectedComponent ? `Explain ${selectedComponent.name}` : 'Explain this component',
    'How are the parts connected?',
    'Explain the assembly process',
    'Explain the disassembly concept',
  ];

  const submitQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || asking) return;

    setAskError(null);
    const userMsg: QAMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      componentContextName: selectedComponent?.name,
      level,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInputQuestion('');
    setAsking(true);

    try {
      const answer = await askContextualQuestion({
        question: trimmed,
        objectContext: analysis,
        selectedComponent,
        explanationLevel: level,
        history: messages.map((m) => ({ role: m.role, text: m.text })),
      });
      const aiMsg: QAMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: answer,
        componentContextName: selectedComponent?.name,
        level,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setAskError(
        err instanceof Error ? err.message : 'Failed to generate contextual explanation.',
      );
    } finally {
      setAsking(false);
    }
  };

  const handleHintSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onReanalyzeWithHints({
      objectName: hintObjectName.trim() || undefined,
      modelNumber: hintModelNumber.trim() || undefined,
      additionalNotes: hintNotes.trim() || undefined,
    });
  };

  return (
    <section
      id="explanations-section"
      aria-label="Multi-Level Explanations and Contextual Q&A"
      className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5"
    >
      {/* Uncertainty / Blurry Image Guidance */}
      {(analysis.needsClearerInput || analysis.confidence !== 'high') && (
        <div className="rounded-xl border border-amber-700/50 bg-amber-950/25 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-200">
                Identification Uncertainty ({analysis.confidence.toUpperCase()} confidence)
              </h3>
              <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                {analysis.uncertaintyReason ||
                  'Visual detail in the uploaded image limits exact verification of internal sub-assemblies.'}
              </p>
              {analysis.followUpPrompts.length > 0 && (
                <ul className="list-disc list-inside text-xs text-amber-200/90 mt-2 space-y-0.5">
                  {analysis.followUpPrompts.map((prompt, i) => (
                    <li key={i}>{prompt}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <form
            onSubmit={handleHintSubmit}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-amber-800/40"
          >
            <input
              type="text"
              value={hintObjectName}
              onChange={(e) => setHintObjectName(e.target.value)}
              placeholder="Object name (optional)"
              className="bg-[#080B12] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <input
              type="text"
              value={hintModelNumber}
              onChange={(e) => setHintModelNumber(e.target.value)}
              placeholder="Brand / model number"
              className="bg-[#080B12] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <input
              type="text"
              value={hintNotes}
              onChange={(e) => setHintNotes(e.target.value)}
              placeholder="Additional description"
              className="bg-[#080B12] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={isReanalyzing}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {isReanalyzing ? 'Re-analyzing…' : 'Refine Analysis'}
            </button>
          </form>
        </div>
      )}

      {/* Three-Level Explanations */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              04. Multi-Level Engineering Explanations
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Tailored specifically to {analysis.objectName}
            </p>
          </div>

          <div className="flex items-center gap-1 bg-[#080B12] border border-slate-800 rounded-lg p-1 shrink-0">
            {(['beginner', 'intermediate', 'expert'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevel(lvl)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  level === lvl
                    ? 'bg-cyan-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 bg-[#080B12]/75 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
            {analysis.explanations[level]}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-800/70 text-xs">
            <div>
              <div className="font-medium text-slate-400 mb-1">Core Working Principle</div>
              <p className="text-slate-300 leading-relaxed">{analysis.workingPrinciple}</p>
            </div>
            <div>
              <div className="font-medium text-slate-400 mb-1">Identifiable Materials</div>
              <p className="text-slate-300 leading-relaxed">
                {analysis.materials.length > 0
                  ? analysis.materials.join(' · ')
                  : 'Materials require physical inspection'}
              </p>
            </div>
            <div>
              <div className="font-medium text-slate-400 mb-1">Real-World Applications</div>
              <p className="text-slate-300 leading-relaxed">
                {analysis.realWorldApplications.length > 0
                  ? analysis.realWorldApplications.join(' · ')
                  : 'General consumer and industrial use'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Contextual Q&A Assistant */}
      <div className="pt-2 border-t border-slate-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Contextual Object Q&A
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Context: {analysis.objectName}
            {selectedComponent ? ` · Focus: ${selectedComponent.name}` : ''}
          </span>
        </div>

        {/* Quick Questions */}
        <div className="flex flex-wrap gap-2 mb-3">
          {quickQuestions.map((q) => (
            <button
              key={q}
              type="button"
              disabled={asking}
              onClick={() => submitQuestion(q)}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#080B12] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Conversation Thread */}
        {messages.length > 0 && (
          <div className="space-y-3 mb-3 max-h-[340px] overflow-y-auto bg-[#080B12]/70 border border-slate-800 rounded-xl p-3.5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-cyan-950/35 border border-cyan-800/40 text-cyan-100 ml-6'
                    : 'bg-[#0F1420] border border-slate-800 text-slate-200 mr-6'
                }`}
              >
                <div className="text-[11px] text-slate-400 mb-1">
                  {msg.role === 'user' ? 'You' : 'INSIDEX'} · {msg.level}
                  {msg.componentContextName ? ` · ${msg.componentContextName}` : ''}
                </div>
                <div className="whitespace-pre-line">{msg.text}</div>
              </div>
            ))}
            {asking && (
              <div className="flex items-center gap-2 text-xs text-cyan-400 px-2 py-1">
                <Loader2 className="w-4 h-4 animate-spin" />
                Generating contextual explanation…
              </div>
            )}
          </div>
        )}

        {askError && (
          <div className="mb-3 rounded-lg border border-rose-700/60 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
            {askError}
          </div>
        )}

        {/* Custom Question Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(inputQuestion);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={inputQuestion}
            onChange={(e) => setInputQuestion(e.target.value)}
            placeholder={`Ask about ${selectedComponent ? selectedComponent.name : analysis.objectName} (${level} level)…`}
            className="flex-1 bg-[#080B12] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={asking || !inputQuestion.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
};
