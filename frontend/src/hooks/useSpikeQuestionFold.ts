/**
 * SPIKE (throwaway): fold a document down to its questions.
 *
 * Keeps the title, every block holding a question (or its answer row), and
 * the headings above each one, so a question still says where it sits; the
 * `variant` keeps more or less around them (`spikeVariants.ts`). Every
 * stretch between is folded behind its first block, drawn as a faded line
 * with a "show" label; clicking it unfolds that stretch in place. Following a
 * link into a folded stretch unfolds it too.
 *
 * Only classes on the rendered blocks change — nothing is inserted — so React
 * keeps owning the markup, and the document's own answer rows go on working.
 */
import { useEffect, type RefObject } from "react";
import type { FoldVariant } from "../lib/spikeVariants";

const HEAD = "spike-fold-head";
const HIDDEN = "spike-fold-hidden";
const KEEP =
  '[data-vantage-oq], [data-vantage-question], [data-vantage-oq-button="row"]';

const level = (el: Element): number => {
  const m = /^H([1-6])$/.exec(el.tagName);
  return m === null ? 0 : Number(m[1]);
};

export function useSpikeQuestionFold(
  containerRef: RefObject<HTMLElement | null>,
  on: boolean,
  variant: FoldVariant,
  /** The run's question ids, for the `run` variant. */
  runIds: readonly string[],
): void {
  useEffect(() => {
    const root = containerRef.current;
    if (root === null) return;
    const opened = new WeakSet<Element>();
    let prose: HTMLElement | null = null;

    const inRun = (el: Element) =>
      runIds.some(
        (id) =>
          el.id === id || el.querySelector(`[id="${CSS.escape(id)}"]`) !== null,
      );
    const clear = (p: HTMLElement) => {
      for (const el of p.querySelectorAll(":scope > ol > li, :scope > ul > li"))
        el.classList.remove(HIDDEN);
      for (const el of p.children) {
        el.classList.remove(HEAD, HIDDEN);
        el.removeAttribute("data-spike-fold");
      }
    };

    const apply = () => {
      const q = root.querySelector(KEEP);
      const p = q?.closest<HTMLElement>(".prose") ?? null;
      if (prose !== null && prose !== p) clear(prose);
      prose = p;
      if (p === null) return;
      if (!on) {
        clear(p);
        return;
      }
      const kids = [...p.children];
      const holds = (el: Element) =>
        variant === "run"
          ? inRun(el)
          : el.matches(KEEP) || el.querySelector(KEEP) !== null;
      const question = kids.map(holds);
      const keep = kids.map(
        (el, i) =>
          question[i] ||
          level(el) === 1 ||
          (variant === "outline" && level(el) !== 0),
      );
      kids.forEach((el, i) => {
        if (!question[i]) return;
        // The headings above each question: the nearest, then each shallower.
        let above = 7;
        let nearest = -1;
        for (let j = i - 1; j >= 0 && above > 2; j--) {
          const l = level(kids[j]);
          if (l !== 0 && l < above) {
            keep[j] = true;
            if (nearest < 0) nearest = j;
            above = l;
          }
        }
        if (variant === "sections" && nearest >= 0) {
          // Its whole section: from its heading to the next as deep or less.
          const l = level(kids[nearest]);
          for (let k = nearest; k < kids.length; k++) {
            if (k > nearest && level(kids[k]) !== 0 && level(kids[k]) <= l)
              break;
            keep[k] = true;
          }
        }
        if (variant === "linked") {
          // What it points at in this document: its links here, and the
          // headings naming an id it mentions (`D-EW4`, `OQ-EW2`, `§5.1`).
          const targets: number[] = [];
          for (const a of el.querySelectorAll<HTMLAnchorElement>(
            "a[href*='#']",
          )) {
            if (decodeURI(a.pathname) !== decodeURI(window.location.pathname))
              continue;
            let block: Element | null = document.getElementById(
              decodeURIComponent(a.hash.slice(1)),
            );
            while (block !== null && block.parentElement !== p)
              block = block.parentElement;
            if (block !== null) targets.push(kids.indexOf(block));
          }
          const text = el.textContent ?? "";
          const ids = new Set(
            text.match(/\b[A-Z]{1,3}-[A-Z]{1,4}\d+\b/g) ?? [],
          );
          const sections = new Set(
            (text.match(/§\s?(\d+(?:\.\d+)*)/g) ?? []).map((m) =>
              m.replace(/§\s?/, ""),
            ),
          );
          kids.forEach((h, k) => {
            if (level(h) === 0) return;
            const t = h.textContent ?? "";
            const num = /^#?\s*(\d+(?:\.\d+)*)\.?\s/.exec(t)?.[1];
            if (
              [...ids].some((id) => t.includes(id)) ||
              (num !== undefined && sections.has(num))
            )
              targets.push(k);
          });
          for (const t of targets) {
            if (t < 0 || question[t]) continue;
            const l = level(kids[t]);
            keep[t] = true;
            if (l === 0) continue;
            for (let k = t + 1; k < kids.length; k++) {
              if (level(kids[k]) !== 0 && level(kids[k]) <= l) break;
              keep[k] = true;
            }
          }
        }
        // Only the run's: a list of questions hides the items not in it.
        if (variant === "run" && (el.tagName === "OL" || el.tagName === "UL")) {
          for (const li of el.children) li.classList.toggle(HIDDEN, !inRun(li));
        }
      });
      let i = 0;
      while (i < kids.length) {
        if (keep[i]) {
          kids[i].classList.remove(HEAD, HIDDEN);
          i++;
          continue;
        }
        let j = i;
        while (j < kids.length && !keep[j]) j++;
        const head = kids[i];
        const open = opened.has(head);
        for (let k = i; k < j; k++) {
          const el = kids[k];
          el.classList.toggle(HEAD, !open && k === i);
          el.classList.toggle(HIDDEN, !open && k > i);
          if (k === i && !open)
            el.setAttribute(
              "data-spike-fold",
              j - i === 1 ? "Show" : `Show ${j - i} blocks`,
            );
          else el.removeAttribute("data-spike-fold");
        }
        i = j;
      }
    };

    /** Unfold the stretch `el` is folded in. */
    const reveal = (el: Element) => {
      if (prose === null) return false;
      let block: Element | null = el;
      while (block !== null && block.parentElement !== prose)
        block = block.parentElement;
      if (block === null) return false;
      if (!block.classList.contains(HEAD) && !block.classList.contains(HIDDEN))
        return false;
      let head: Element | null = block;
      while (head !== null && !head.classList.contains(HEAD))
        head = head.previousElementSibling;
      if (head === null) return false;
      opened.add(head);
      apply();
      return true;
    };

    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      const head = t?.closest(`.${HEAD}`);
      if (head != null && root.contains(head)) {
        e.preventDefault();
        e.stopPropagation();
        opened.add(head);
        apply();
        return;
      }
      const a = t?.closest<HTMLAnchorElement>("a[href*='#']");
      if (a == null) return;
      const id = decodeURIComponent(a.hash.slice(1));
      window.setTimeout(() => {
        const target = document.getElementById(id);
        if (target !== null && reveal(target))
          target.scrollIntoView({ block: "start" });
      }, 0);
    };

    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    });
    observer.observe(root, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    apply();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("click", onClick, true);
      if (prose !== null) clear(prose);
    };
  }, [containerRef, on, variant, runIds]);
}
