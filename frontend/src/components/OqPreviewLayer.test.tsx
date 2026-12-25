/**
 * The Open Question hover card (`docs/design/oq-hover-preview.md` §2), driven
 * with the events a browser sends over links the app's own `MarkdownViewer`
 * rendered.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { MarkdownViewer } from "./MarkdownViewer";
import { OqPreviewLayer } from "./OqPreviewLayer";
import {
  resetPlanningTrackers,
  usePlanningStore,
} from "../stores/usePlanningStore";
import { useRepoStore } from "../stores/useRepoStore";
import { indexOf, questionDirective } from "../test/planning";

vi.mock("axios");

const HERE = "docs/here.md";
const BODY = [
  "See [live](a.md#OQ-1), [ruled](a.md#OQ-9), [OQ-9](a.md#decision-ledger),",
  "[mention](a.md#OQ-7), [missing](a.md#OQ-404), [own](#OQ-5) and",
  "[plain](a.md).",
  "",
  "OQ-5 is only named here.",
].join("\n");
const TREE = {
  [HERE]: `---\nstatus: accepted\n---\n\n${BODY}\n`,
  "docs/a.md": [
    "---",
    "status: accepted",
    "stage: DECIDED",
    "---",
    "",
    "1. \u{1F4AC} **OQ-1: Which way?**",
    "",
    `   ${questionDirective("\u{1F4AC}", "OQ-1", "Go left.")}`,
    "",
    "   Some background.",
    "",
    "## Decision Ledger",
    "",
    "| ID | Decision | Date |",
    "| --- | --- | --- |",
    "| OQ-9 | Keep it | 2026-12-24 |",
    "",
    "OQ-7 was dropped.",
    "",
  ].join("\n"),
};

function Go() {
  const navigate = useNavigate();
  return <button onClick={() => navigate("/elsewhere")}>go</button>;
}

function draw() {
  render(
    <MemoryRouter>
      <OqPreviewLayer />
      <Go />
      <div data-testid="pane">
        <MarkdownViewer content={BODY} currentPath={HERE} />
      </div>
    </MemoryRouter>,
  );
}

const link = (name: string) => screen.getByRole("link", { name });
const card = () => screen.queryByRole("group", { name: /^Preview of/ });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** The pointer moves from `from` to `to`, as a browser reports it. */
const move = (from: Element, to: Element) => {
  fireEvent.pointerOut(from, { relatedTarget: to });
  fireEvent.pointerOver(to, { relatedTarget: from });
};
const hover = (name: string) => {
  move(document.body, link(name));
  wait(300);
};

beforeEach(() => {
  vi.useFakeTimers();
  resetPlanningTrackers();
  useRepoStore.setState({
    reposLoaded: true,
    isMultiRepo: false,
    currentRepo: null,
  });
  usePlanningStore.setState({
    byRepo: {
      "": {
        status: "ready",
        index: indexOf(TREE),
        version: 1,
        rescanning: false,
        hashes: {},
      },
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("OqPreviewLayer", () => {
  it("opens after a 300 ms dwell, and not before", () => {
    draw();
    move(document.body, link("ruled"));
    wait(299);
    expect(card()).toBeNull();
    wait(1);
    expect(card()).toHaveAccessibleName("Preview of OQ-9");
    expect(card()).toHaveTextContent("Ruled");
    expect(card()).toHaveTextContent("docs/a.md");
    expect(card()).toHaveTextContent("Keep it");
    expect(card()).toHaveTextContent("2026-12-24");
    expect(link("ruled")).toHaveAttribute("aria-describedby", card()!.id);
  });

  it("shows a live question's state, title, leaning and text", () => {
    draw();
    hover("live");
    for (const text of ["Open", "OQ-1: Which way?", "Go left.", "background"]) {
      expect(card()).toHaveTextContent(text);
    }
  });

  it("serves a heading link by its text, a mention, and a same-document link", () => {
    draw();
    hover("OQ-9");
    expect(card()).toHaveTextContent("Keep it");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("mention");
    expect(card()).toHaveAccessibleName("Preview of OQ-7");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("own");
    expect(card()).toHaveAccessibleName("Preview of OQ-5");
  });

  it.each(["missing", "plain"])("shows nothing for the %s link", (name) => {
    draw();
    hover(name);
    wait(1000);
    expect(card()).toBeNull();
  });

  it("shows nothing until the index is ready", () => {
    usePlanningStore.setState({ byRepo: {} });
    draw();
    hover("ruled");
    expect(card()).toBeNull();
  });

  it("never flashes under a pointer sweeping across links", () => {
    draw();
    move(document.body, link("live"));
    wait(200);
    move(link("live"), link("ruled"));
    wait(200);
    expect(card()).toBeNull();
    move(link("ruled"), document.body);
    wait(1000);
    expect(card()).toBeNull();
  });

  it("keeps the card while the pointer crosses onto it, and closes 150 ms after it leaves", () => {
    draw();
    hover("ruled");
    move(link("ruled"), document.body);
    wait(149);
    move(document.body, card()!);
    wait(1000);
    expect(card()).not.toBeNull();
    move(card()!, document.body);
    wait(149);
    expect(card()).not.toBeNull();
    wait(1);
    expect(card()).toBeNull();
    expect(link("ruled")).not.toHaveAttribute("aria-describedby");
  });

  it("replaces the card after the dwell on another link", () => {
    draw();
    hover("ruled");
    move(link("ruled"), link("live"));
    wait(300);
    expect(card()).toHaveAccessibleName("Preview of OQ-1");
  });

  it("keeps the card while a text selection is dragged out of it", () => {
    draw();
    hover("ruled");
    move(link("ruled"), card()!);
    fireEvent.pointerDown(card()!);
    fireEvent.pointerOut(card()!, { buttons: 1, relatedTarget: document.body });
    fireEvent.pointerOver(document.body, { buttons: 1 });
    wait(1000);
    expect(card()).not.toBeNull();
    fireEvent.pointerUp(document.body);
    wait(150);
    expect(card()).toBeNull();
  });

  it("opens at once on keyboard focus and closes when focus leaves", () => {
    draw();
    act(() => link("ruled").focus());
    expect(card()).not.toBeNull();
    act(() => screen.getByText("Open in new tab").focus());
    expect(card()).not.toBeNull();
    act(() => screen.getByText("go").focus());
    expect(card()).toBeNull();
  });

  it("does not open on the focus a click makes", () => {
    draw();
    fireEvent.pointerDown(link("ruled"));
    act(() => link("ruled").focus());
    wait(1000);
    expect(card()).toBeNull();
  });

  it("returns focus to the link on Escape from inside, without reopening", () => {
    draw();
    act(() => link("ruled").focus());
    act(() => screen.getByText("Open in new tab").focus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(card()).toBeNull();
    expect(link("ruled")).toHaveFocus();
  });

  it.each<[string, () => void]>([
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["a press outside", () => fireEvent.pointerDown(document.body)],
    ["a press on the link", () => fireEvent.pointerDown(link("ruled"))],
    ["a resize", () => fireEvent(window, new Event("resize"))],
    ["an outside scroll", () => fireEvent.scroll(screen.getByTestId("pane"))],
    ["a route change", () => fireEvent.click(screen.getByText("go"))],
  ])("closes on %s", (_, dismiss) => {
    draw();
    hover("ruled");
    expect(card()).not.toBeNull();
    dismiss();
    expect(card()).toBeNull();
  });

  it("stays open for a press or a scroll inside it", () => {
    draw();
    hover("ruled");
    fireEvent.pointerDown(card()!);
    fireEvent.scroll(card()!.querySelector("[data-oq-preview-body]")!);
    expect(card()).not.toBeNull();
  });

  it("keeps the card when a press inside it blurs the link", () => {
    draw();
    act(() => link("ruled").focus());
    expect(card()).not.toBeNull();
    fireEvent.pointerDown(card()!);
    // A press on text that cannot take focus blurs the link, with no new focus.
    act(() => link("ruled").blur());
    expect(card()).not.toBeNull();
    fireEvent.pointerUp(card()!);
    // Tabbing away from the link still closes it.
    act(() => link("ruled").focus());
    act(() => screen.getByText("go").focus());
    expect(card()).toBeNull();
  });

  it("shows the question's ID in the header, once, for every kind", () => {
    draw();
    hover("live");
    const header = card()!.firstElementChild as HTMLElement;
    expect(header).toHaveTextContent("OQ-1");
    expect(card()).toHaveTextContent("OQ-1: Which way?");
    expect(card()).not.toHaveTextContent("OQ-1: OQ-1");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("ruled");
    expect(card()!.firstElementChild).toHaveTextContent("OQ-9");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("mention");
    expect(card()!.firstElementChild).toHaveTextContent("OQ-7");
  });

  it("offers the link's own address in a new tab", () => {
    draw();
    hover("ruled");
    const open = screen.getByRole("link", { name: "Open in new tab" });
    expect(open).toHaveAttribute(
      "href",
      (link("ruled") as HTMLAnchorElement).href,
    );
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
  });
});
