package main

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/spf13/cobra"

	"github.com/mschulkind-oss/vantage/internal/config"
	"github.com/mschulkind-oss/vantage/internal/static"
)

// newBuildCmd builds the `build` command: render a self-contained static site
// from a Markdown repository via internal/static. The output directory is
// required; the repository defaults to the current directory.
func newBuildCmd() *cobra.Command {
	var (
		output       string
		name         string
		frontendDist string
	)

	cmd := &cobra.Command{
		Use:   "build [path]",
		Short: "Build a self-contained static site",
		Long: "Build a static site from a Markdown repository.\n\n" +
			"Generates a fully self-contained static site with pre-rendered API\n" +
			"data (content, git history, diffs, file metadata) that any static file\n" +
			"server can host. The frontend detects static mode automatically and\n" +
			"reads from these files instead of a live API.",
		Args: cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			source := "."
			if len(args) == 1 {
				source = args[0]
			}
			src, err := filepath.Abs(source)
			if err != nil {
				return fmt.Errorf("resolving source: %w", err)
			}
			out, err := filepath.Abs(output)
			if err != nil {
				return fmt.Errorf("resolving output: %w", err)
			}

			excludeDirs := slices.Clone(config.DefaultExcludeDirs)
			if rel, err := filepath.Rel(src, out); err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				base := filepath.Base(out)
				if !slices.Contains(excludeDirs, base) {
					excludeDirs = append(excludeDirs, base)
				}
			}

			if err := static.Build(static.Config{
				Source:         src,
				Output:         out,
				RepoName:       name,
				ExcludeDirs:    excludeDirs,
				UseIgnoreFiles: true,
				FrontendDist:   frontendDist,
			}); err != nil {
				return err
			}

			// Through the command's own writer, not straight to stdout, so the
			// hints can be asserted — they name deploy commands that go stale
			// when a vendor moves on, which is exactly what happened to the
			// Cloudflare one below.
			w := cmd.OutOrStdout()
			fmt.Fprintln(w, "\nStatic site built successfully!")
			fmt.Fprintf(w, "Output: %s\n", out)
			fmt.Fprintln(w, "\nTo deploy to S3:")
			fmt.Fprintf(w, "  aws s3 sync %s s3://your-bucket/path/\n", out)
			fmt.Fprintln(w, "  Note: navigate to .../index.html (S3 does not auto-serve index.html for subdirs)")
			// Workers with static assets, not `wrangler pages deploy`: Pages is
			// the older product, and `--assets` is what replaced Workers Sites.
			// This repo's own doc site deploys the same way, through the
			// `[assets]` block in docs-wrangler.toml.
			fmt.Fprintln(w, "\nTo deploy to Cloudflare Workers:")
			fmt.Fprintf(w, "  npx wrangler deploy --assets %s\n", out)
			return nil
		},
	}

	f := cmd.Flags()
	f.StringVarP(&output, "output", "o", "", "Output directory for the static site (required)")
	f.StringVarP(&name, "name", "n", "", "Repository display name (defaults to source directory name)")
	f.StringVar(&frontendDist, "frontend-dist", "", "Built frontend to use instead of the embedded one (a Vite build's output directory)")
	_ = cmd.MarkFlagRequired("output")

	return cmd
}
