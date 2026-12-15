import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STYLE_GUIDE } from "../../vantage-md/src/styleGuide.js";
import { run } from "../src/cli.js";
import { buildInitTemplate } from "../src/commands/init.js";
import { EXIT_OK, EXIT_USAGE } from "../src/exit.js";
import { bufferIo } from "../src/io.js";
import { makeTree } from "./helpers.js";

describe("buildInitTemplate", () => {
  it.each(["agents-md", "skill"] as const)(
    "%s emits a thin pointer and never embeds STYLE_GUIDE",
    (format) => {
      const snippet = buildInitTemplate(format);

      expect(snippet).toContain("uvx vantage-check style-guide");
      expect(snippet).toContain("uvx vantage-check <file>");
      expect(snippet).toContain("2");
      expect(snippet).toContain(".vantage.toml");

      expect(snippet).not.toContain(STYLE_GUIDE.trim());
      expect(snippet).not.toContain("Never use leading slashes");
      expect(snippet).not.toContain("Frontmatter (Metadata)");
    },
  );

  it("emits SKILL.md YAML frontmatter with name and description for Vantage", () => {
    const skill = buildInitTemplate("skill");

    expect(skill).toMatch(/^---\nname: [^\n]+\ndescription: [^\n]+\n---\n/);
    expect(skill).toContain("Markdown documents viewed in Vantage");
  });
});

describe("init command", () => {
  it("prints the agents-md snippet to stdout by default and touches no files", async () => {
    const root = makeTree({});
    const io = bufferIo(root);

    const code = await run(["init"], io);

    expect(code).toBe(EXIT_OK);
    expect(io.stdout).toBe(buildInitTemplate("agents-md"));
    expect(io.stderr).toBe("");
    expect(readdirSync(root)).toEqual([]);
  });

  it("supports explicit --format agents-md and --format=skill", async () => {
    const agentsIo = bufferIo();
    expect(await run(["init", "--format", "agents-md"], agentsIo)).toBe(
      EXIT_OK,
    );
    expect(agentsIo.stdout).toBe(buildInitTemplate("agents-md"));
    expect(agentsIo.stderr).toBe("");

    const skillIo = bufferIo();
    expect(await run(["init", "--format=skill"], skillIo)).toBe(EXIT_OK);
    expect(skillIo.stdout).toBe(buildInitTemplate("skill"));
    expect(skillIo.stderr).toBe("");
  });

  it("exits 2 with empty stdout on invalid arguments", async () => {
    for (const argv of [
      ["init", "--format", "nope"],
      ["init", "--unknown"],
      ["init", "extra"],
    ]) {
      const io = bufferIo();
      const code = await run(argv, io);
      expect(code, argv.join(" ")).toBe(EXIT_USAGE);
      expect(io.stdout, argv.join(" ")).toBe("");
      expect(io.stderr, argv.join(" ")).not.toBe("");
    }
  });

  it("generates a SKILL.md that passes vantage-check with zero findings", async () => {
    const skill = buildInitTemplate("skill");
    const root = makeTree({ "SKILL.md": skill });
    const io = bufferIo(root);

    const code = await run(["check", "SKILL.md"], io);

    expect(code).toBe(EXIT_OK);
    expect(io.stdout).toContain("1 file checked, nothing to fix");
    expect(io.stderr).toBe("");
  });
});
