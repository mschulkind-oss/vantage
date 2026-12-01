/**
 * SPIKE (throwaway, dev builds only): a 🧪 button in the bottom-left corner
 * whose popup flips between the mock-up variants.
 */
import React, { useState } from "react";
import { FOLDS, setVariants, useVariants } from "../lib/spikeVariants";
import { setRun, useRun } from "../lib/spikeRun";

export const SpikeVariants: React.FC = () => {
  const [open, setOpen] = useState(false);
  const variants = useVariants();
  const run = useRun();
  if (!import.meta.env.DEV) return null;

  const option = (
    key: string,
    checked: boolean,
    onPick: () => void,
    label: string,
    detail?: string,
  ) => (
    <label
      key={key}
      className="flex cursor-pointer gap-2 rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
    >
      <input
        type="radio"
        checked={checked}
        onChange={onPick}
        className="mt-0.5"
      />
      <span>
        <span className="block text-slate-800 dark:text-slate-100">
          {label}
        </span>
        {detail !== undefined && (
          <span className="block text-[12px] text-slate-500 dark:text-slate-400">
            {detail}
          </span>
        )}
      </span>
    </label>
  );

  return (
    <div className="fixed bottom-4 left-4 z-50 text-[13px]">
      {open && (
        <div className="mb-2 w-80 rounded-md border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-1 font-semibold text-slate-700 dark:text-slate-200">
            Questions view folds to
          </div>
          {FOLDS.map((f) =>
            option(
              f.id,
              variants.fold === f.id,
              () => {
                setVariants({ fold: f.id });
                if (run !== null && run.view !== "questions")
                  setRun({ ...run, view: "questions" });
              },
              f.label,
              f.detail,
            ),
          )}
          <div className="mt-3 mb-1 font-semibold text-slate-700 dark:text-slate-200">
            After an answer
          </div>
          {option(
            "adv-on",
            variants.advance,
            () => setVariants({ advance: true }),
            "Move on to the next open question",
          )}
          {option(
            "adv-off",
            !variants.advance,
            () => setVariants({ advance: false }),
            "Stay; I press Skip or n",
          )}
          <div className="mt-3 mb-1 font-semibold text-slate-700 dark:text-slate-200">
            Side panel (mock-up A)
          </div>
          {run === null ? (
            <p className="px-1.5 text-[12px] text-slate-500">
              Start a run first.
            </p>
          ) : (
            <>
              {option(
                "panel-off",
                !run.panel,
                () => setRun({ ...run, panel: false }),
                "Off",
              )}
              {option(
                "panel-on",
                run.panel,
                () => setRun({ ...run, panel: true }),
                "The question beside its document",
              )}
            </>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Mock-up variants (dev only)"
        className="rounded-full border border-slate-300 bg-white px-2.5 py-1 shadow-sm hover:border-blue-400 dark:border-slate-600 dark:bg-slate-800"
      >
        🧪
      </button>
    </div>
  );
};
