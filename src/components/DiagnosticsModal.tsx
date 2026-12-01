import React, { useEffect, useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, X, XCircle } from 'lucide-react';
import type { DiagnosticCheckResult } from '../types/disaster';
import { runDiagnosticsSuite } from '../engine/diagnostics';

interface DiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Interactive "Run Diagnostics & Unit Tests" modal executing live assertions for:
 * - Georeferencing <= 10m accuracy verification
 * - Haversine spatial distance math
 * - Input/coordinate validation, XSS sanitization & CSV injection protection
 * - GeoJSON & CSV export schema integrity
 * - Layer toggle consistency & hazard-avoiding rescue routing
 */
export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({ isOpen, onClose }) => {
  const [results, setResults] = useState<DiagnosticCheckResult[]>([]);
  const [lastRunAt, setLastRunAt] = useState<string>('');

  const executeSuite = () => {
    const next = runDiagnosticsSuite();
    setResults(next);
    setLastRunAt(new Date().toLocaleTimeString());
  };

  useEffect(() => {
    if (isOpen) {
      executeSuite();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const passedCount = results.filter((r) => r.passed).length;
  const allPassed = results.length > 0 && passedCount === results.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="diagnostics-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-[#0C121D] border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-[#0A0F19]">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="diagnostics-modal-title" className="text-base font-semibold text-slate-100">
                System Diagnostics &amp; Unit Test Suite
              </h2>
              <p className="text-xs font-mono text-slate-400">
                Real-time verification · Last run {lastRunAt}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close diagnostics modal"
            className="inline-flex items-center justify-center w-9 h-9 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Summary Banner */}
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b text-xs font-mono ${
            allPassed
              ? 'bg-emerald-950/35 border-emerald-800/60 text-emerald-200'
              : 'bg-rose-950/40 border-rose-800/60 text-rose-200'
          }`}
        >
          <span>
            {allPassed
              ? `ALL CHECKS PASSED · ${passedCount} / ${results.length} assertions verified`
              : `FAILURES DETECTED · ${passedCount} / ${results.length} assertions passed`}
          </span>
          <span>Automated CLI suite: src/engine/tests.test.ts</span>
        </div>

        {/* Assertion Results List */}
        <div className="p-4 overflow-y-auto space-y-2.5">
          {results.map((item) => (
            <div
              key={item.id}
              data-testid={`diag-row-${item.id}`}
              className="p-3 rounded-lg bg-[#080D16] border border-slate-800"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {item.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-slate-400">{item.category}</div>
                    <h3 className="text-sm font-semibold text-slate-100">{item.name}</h3>
                  </div>
                </div>
                <div className="text-xs font-mono tabular-nums text-right shrink-0">
                  <span className={item.passed ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                    {item.passed ? 'PASS' : 'FAIL'}
                  </span>
                  <span className="text-slate-500 ml-2">{item.durationMs} ms</span>
                </div>
              </div>
              <p className="text-xs font-mono text-slate-300 mt-1.5 pl-6 leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-slate-800 bg-[#0A0F19]">
          <button
            type="button"
            onClick={executeSuite}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-cyan-100 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/50 rounded-md transition-colors min-h-[40px]"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Re-run Assertions</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-200 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md transition-colors min-h-[40px]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
