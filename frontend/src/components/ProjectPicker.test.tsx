import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ProjectPicker } from "./ProjectPicker";

const hrefFor = (name: string) => `/${name}`;

function renderPicker() {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <ProjectPicker
        isOpen
        onClose={onClose}
        onSelect={onSelect}
        hrefFor={hrefFor}
        repos={[{ name: "alpha" }, { name: "beta" }]}
      />
    </MemoryRouter>,
  );
  return { onSelect, onClose };
}

/** A name is split into per-character spans, so find its row by its text. */
function row(name: string): HTMLElement {
  const el = [
    ...document.querySelectorAll<HTMLElement>("[data-project-item]"),
  ].find((r) => r.textContent === name);
  if (!el) throw new Error(`no row for ${name}`);
  return el;
}

describe("ProjectPicker rows", () => {
  // Record whether the picker left the click to the browser, then cancel it so
  // jsdom does not attempt a real navigation.
  let defaultPrevented: boolean | undefined;
  const recordClick = (e: MouseEvent) => {
    defaultPrevented = e.defaultPrevented;
    e.preventDefault();
  };

  beforeEach(() => {
    defaultPrevented = undefined;
    document.addEventListener("click", recordClick);
  });
  afterEach(() => {
    document.removeEventListener("click", recordClick);
  });

  it("are links to hrefFor's route", () => {
    renderPicker();
    const a = row("alpha");
    expect(a.tagName).toBe("A");
    expect(a).toHaveAttribute("href", "/alpha");
    expect(row("beta")).toHaveAttribute("href", "/beta");
  });

  it("navigate through onSelect on a plain click, and close", () => {
    const { onSelect, onClose } = renderPicker();
    fireEvent.click(row("beta"));
    expect(onSelect).toHaveBeenCalledWith("beta");
    expect(onClose).toHaveBeenCalled();
    expect(defaultPrevented).toBe(true);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }])(
    "leave a modified click (%o) to the browser",
    (modifier) => {
      const { onSelect, onClose } = renderPicker();
      fireEvent.click(row("beta"), modifier);
      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(defaultPrevented).toBe(false);
    },
  );

  it("still select on hover", () => {
    renderPicker();
    fireEvent.mouseEnter(row("beta"));
    expect(row("beta").className).toContain("bg-accent-wash");
    expect(row("alpha").className).not.toContain("bg-accent-wash");
  });
});

describe("ProjectPicker Enter", () => {
  let open: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    open = vi.spyOn(window, "open").mockReturnValue(null);
  });
  afterEach(() => {
    open.mockRestore();
  });

  const input = () => screen.getByRole("textbox");

  it("selects the highlighted row and closes on a plain Enter", () => {
    const { onSelect, onClose } = renderPicker();
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("beta");
    expect(onClose).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each([{ altKey: true }, { ctrlKey: true }, { metaKey: true }])(
    "opens the highlighted row in a new tab on a modified Enter (%o)",
    (modifier) => {
      const { onSelect, onClose } = renderPicker();
      fireEvent.keyDown(input(), { key: "ArrowDown" });
      fireEvent.keyDown(input(), { key: "Enter", ...modifier });
      expect(open).toHaveBeenCalledWith("/beta", "_blank", "noopener");
      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    },
  );

  it("exposes dialog semantics and closes on Escape", () => {
    const { onClose } = renderPicker();
    const dialog = screen.getByRole("dialog", { name: "Switch project" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose once when Escape is pressed inside the search input", () => {
    const { onClose } = renderPicker();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("preserves typed query and input focus when re-rendered with a new onClose", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <ProjectPicker
          isOpen
          onClose={() => {}}
          onSelect={onSelect}
          hrefFor={hrefFor}
          repos={[{ name: "alpha" }, { name: "beta" }]}
        />
      </MemoryRouter>,
    );
    const box = input() as HTMLInputElement;
    box.focus();
    fireEvent.change(box, { target: { value: "bet" } });
    expect(box.value).toBe("bet");

    rerender(
      <MemoryRouter>
        <ProjectPicker
          isOpen
          onClose={() => {}}
          onSelect={onSelect}
          hrefFor={hrefFor}
          repos={[{ name: "alpha" }, { name: "beta" }]}
        />
      </MemoryRouter>,
    );
    expect((input() as HTMLInputElement).value).toBe("bet");
    expect(document.activeElement).toBe(input());
  });
});
