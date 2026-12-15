import { chmodSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLE_GUIDE } from "../../vantage-md/src/styleGuide.js";
import { run } from "../src/cli.js";
import { buildInitTemplate, initCommand } from "../src/commands/init.js";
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

  it("creates a missing AGENTS.md with --write", async () => {
    const root = makeTree({});
    const io = bufferIo(root);

    const code = await run(["init", "--write"], io);

    expect(code).toBe(EXIT_OK);
    expect(io.stderr).toBe("");
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(
      buildInitTemplate("agents-md"),
    );
    expect(readdirSync(root)).toEqual(["AGENTS.md"]);
  });

  it("appends to an existing AGENTS.md after a blank line", async () => {
    const root = makeTree({ "AGENTS.md": "# Project\n\nSome notes.\n" });
    const io = bufferIo(root);

    const code = await run(["init", "--write"], io);

    expect(code).toBe(EXIT_OK);
    expect(io.stderr).toBe("");
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(
      `# Project\n\nSome notes.\n\n${buildInitTemplate("agents-md")}`,
    );
    expect(readdirSync(root)).toEqual(["AGENTS.md"]);
  });

  it("appends after a blank line even when existing AGENTS.md has no trailing newline", async () => {
    const root = makeTree({ "AGENTS.md": "# Project" });
    const io = bufferIo(root);

    const code = await run(["init", "--write"], io);

    expect(code).toBe(EXIT_OK);
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(
      `# Project\n\n${buildInitTemplate("agents-md")}`,
    );
  });

  it("refuses with exit 2 when AGENTS.md already contains the Vantage pointer stanza", async () => {
    const initial = `# Project\n\n${buildInitTemplate("agents-md")}`;
    const root = makeTree({ "AGENTS.md": initial });
    const io = bufferIo(root);

    const code = await run(["init", "--write"], io);

    expect(code).toBe(EXIT_USAGE);
    expect(io.stdout).toBe("");
    expect(io.stderr).not.toBe("");
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(initial);
    expect(readdirSync(root)).toEqual(["AGENTS.md"]);
  });

  it("creates parent directories and writes .agents/skills/vantage-markdown/SKILL.md, which passes vantage-check", async () => {
    const root = makeTree({});
    const io = bufferIo(root);

    const code = await run(["init", "--format", "skill", "--write"], io);

    expect(code).toBe(EXIT_OK);
    expect(io.stderr).toBe("");
    const skillRel = ".agents/skills/vantage-markdown/SKILL.md";
    expect(readFileSync(join(root, skillRel), "utf8")).toBe(
      buildInitTemplate("skill"),
    );

    const checkIo = bufferIo(root);
    const checkCode = await run(["check", skillRel], checkIo);
    expect(checkCode).toBe(EXIT_OK);
    expect(checkIo.stdout).toContain("1 file checked, nothing to fix");
    expect(checkIo.stderr).toBe("");
  });

  it.skipIf(process.getuid?.() === 0)(
    "fails cleanly without leaving a partial file when the target directory is unwritable",
    async () => {
      const root = makeTree({});
      chmodSync(root, 0o555);
      const io = bufferIo(root);

      try {
        const code = await run(["init", "--write"], io);
        expect(code).not.toBe(EXIT_OK);
        expect(io.stderr).not.toBe("");
        expect(readdirSync(root)).toEqual([]);
      } finally {
        chmodSync(root, 0o755);
      }
    },
  );

  it("cleans up the temporary file and leaves the target untouched when rename fails", () => {
    const initial = "# Project\n";
    const root = makeTree({ "AGENTS.md": initial });
    const io = bufferIo(root);

    const code = initCommand({ format: "agents-md", write: true }, io, {
      renameSync: () => {
        const error = new Error(
          "EACCES: permission denied",
        ) as NodeJS.ErrnoException;
        error.code = "EACCES";
        throw error;
      },
    });

    expect(code).not.toBe(EXIT_OK);
    expect(io.stderr).not.toBe("");
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(initial);
    expect(readdirSync(root)).toEqual(["AGENTS.md"]);
  });
});
