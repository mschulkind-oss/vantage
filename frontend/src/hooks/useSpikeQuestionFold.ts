/**
 * SPIKE (throwaway): fold a document down to its questions.
 *
 * Keeps the title, every block holding a question (or its answer row), and
 * the headings above each one, so a question still says where it sits. Every
 * stretch between is folded behind its first block, drawn as a faded line
 * with a "show" label; clicking it unfolds that stretch in place. Following a
 * link into a folded stretch unfolds it too.
 *
 * Only classes on the rendered blocks change — nothing is inserted — so React
 * keeps owning the markup, and the document's own answer rows go on working.
 */
import { useEffect, type RefObject } from "react";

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
  /** Called after each fold, so the caller can keep its question in view. */
  onFolded?: () => void,
): void {
  useEffect(() => {
    const root = containerRef.current;
    if (root === null) return;
    const opened = new WeakSet<Element>();
    let prose: HTMLElement | null = null;
    let announced = false;

    const clear = (p: HTMLElement) => {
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
      const keep = kids.map(
        (el) =>
          level(el) === 1 ||
          el.matches(KEEP) ||
          el.querySelector(KEEP) !== null,
      );
      // The headings above each kept block: the nearest, then each shallower.
      kids.forEach((el, i) => {
        if (!keep[i] || level(el) !== 0) return;
        let above = 7;
        for (let j = i - 1; j >= 0 && above > 2; j--) {
          const l = level(kids[j]);
          if (l !== 0 && l < above) {
            keep[j] = true;
            above = l;
          }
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
      // Once per fold, not on every change under it: an answer box opening
      // must not pull the page back to the question.
      if (!announced) {
        announced = true;
        onFolded?.();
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
  }, [containerRef, on, onFolded]);
}
