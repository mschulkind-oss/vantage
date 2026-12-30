package git

import (
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/mschulkind-oss/vantage/internal/model"
)

// dirHasGit reports whether dir contains a ".git" directory (not a worktree file).
func dirHasGit(dir string) bool {
	info, err := os.Stat(filepath.Join(dir, ".git"))
	return err == nil && info.IsDir()
}

const (
	maxWorktreeGitFileBytes = 64 << 10
	maxUntrackedDiffBytes   = 4 << 20
)

// readGitDirFile reads dir/.git when it is a bounded regular non-symlink file
// starting with "gitdir:", returning the trimmed target path.
func readGitDirFile(dir string) (string, bool) {
	gitPath := filepath.Join(dir, ".git")
	info, err := os.Lstat(gitPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxWorktreeGitFileBytes {
		return "", false
	}
	f, err := openRegularNoFollow(gitPath)
	if err != nil {
		return "", false
	}
	defer f.Close()

	openedInfo, err := f.Stat()
	if err != nil || !openedInfo.Mode().IsRegular() || !os.SameFile(info, openedInfo) || openedInfo.Size() > maxWorktreeGitFileBytes {
		return "", false
	}
	data, err := io.ReadAll(io.LimitReader(f, maxWorktreeGitFileBytes+1))
	if err != nil || len(data) > maxWorktreeGitFileBytes {
		return "", false
	}
	line := strings.TrimSpace(string(data))
	target, ok := strings.CutPrefix(line, "gitdir:")
	if !ok {
		return "", false
	}
	return strings.TrimSpace(target), true
}

func isSubmoduleGitDir(baseDir, target string) bool {
	slashed := filepath.ToSlash(target)
	if strings.Contains(slashed, "/.git/modules/") || strings.HasPrefix(slashed, ".git/modules/") {
		return true
	}
	gitDir := target
	if !filepath.IsAbs(gitDir) {
		gitDir = filepath.Join(baseDir, gitDir)
	}
	if info, err := os.Stat(gitDir); err == nil && info.IsDir() {
		// Linked worktrees always carry a commondir file; submodules and
		// --separate-git-dir repositories do not.
		_, err := os.Stat(filepath.Join(gitDir, "commondir"))
		return err != nil
	}
	return false
}

// IsWorktree reports whether dir is a linked git worktree (where .git is a file
// pointing to a worktree gitdir, as created by "git worktree add"). Submodules
// and --separate-git-dir checkouts return false.
func IsWorktree(dir string) bool {
	target, ok := readGitDirFile(dir)
	if !ok {
		return false
	}
	return !isSubmoduleGitDir(dir, target)
}

// IsRepoBoundary reports whether dir is the root of a repository other than the
// one being served: it holds a .git directory, or a .git gitdir file (linked
// worktree, submodule, or --separate-git-dir). A walk that stops at
// repositories never enters one.
func IsRepoBoundary(dir string) bool {
	if dirHasGit(dir) {
		return true
	}
	_, ok := readGitDirFile(dir)
	return ok
}

// isFile reports whether path exists and is a regular file.
func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

// statRegularNonSymlink stats path and reports its info only when it is an
// existing regular file that is not a symlink. Symlinks are excluded from
// recents.
func statRegularNonSymlink(path string) (os.FileInfo, bool) {
	li, err := os.Lstat(path)
	if err != nil {
		return nil, false
	}
	if li.Mode()&os.ModeSymlink != 0 {
		return nil, false
	}
	if !li.Mode().IsRegular() {
		return nil, false
	}
	return li, true
}

// hasHiddenParent reports whether any parent directory component of rel (i.e.
// every segment except the final filename) begins with a dot.
func hasHiddenParent(rel string) bool {
	parts := strings.Split(rel, "/")
	for _, p := range parts[:len(parts)-1] {
		if strings.HasPrefix(p, ".") {
			return true
		}
	}
	return false
}

// readFileReplace reads path as UTF-8, replacing invalid sequences with the
// Unicode replacement character so the result is always valid UTF-8. It refuses
// non-regular files (such as FIFOs) and files exceeding maxUntrackedDiffBytes.
func readFileReplace(path string) (string, error) {
	f, err := openNonBlock(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxUntrackedDiffBytes {
		return "", errors.New("git: not a bounded regular file")
	}
	data, err := io.ReadAll(io.LimitReader(f, maxUntrackedDiffBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) > maxUntrackedDiffBytes {
		return "", errors.New("git: file exceeds diff limit")
	}
	if utf8.Valid(data) {
		return string(data), nil
	}
	return strings.ToValidUTF8(string(data), "�"), nil
}

// splitLinesNoTrailing splits s on newlines (used by the untracked-file diff):
// a final trailing newline does not produce a trailing empty element. "\r\n"
// and "\r" are normalized to "\n" first.
func splitLinesNoTrailing(s string) []string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	if s == "" {
		return nil
	}
	lines := strings.Split(s, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

// discoverChildRepos returns immediate child directories of repoPath that are
// git repositories, skipping hidden and excluded directories. It is used when
// repoPath is not itself a git repo (e.g. ~/projects containing project_a/.git).
func (s *GitService) discoverChildRepos() []string {
	if s.opts.StopAtRepos {
		// Each child repository is a project of its own; none of its files
		// belong to this one.
		return nil
	}
	entries, err := os.ReadDir(s.repoPath)
	if err != nil {
		slog.Debug("git: cannot scan for child repos", "path", s.repoPath, "error", err)
		return nil
	}
	var repos []string
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		if _, excluded := s.excludeDirs[name]; excluded {
			continue
		}
		full := filepath.Join(s.repoPath, name)
		if dirHasGit(full) {
			repos = append(repos, full)
		}
	}
	return repos
}

// looseMarkdown collects matching files (untracked, all of them) from the top
// level and from non-git subdirectories of repoPath. Directories named in
// childRepoNames are skipped (their files are gathered via delegation), as are
// hidden and excluded directories. Symlinks are skipped. Paths already in seen
// are not re-added. The returned paths are relative to repoPath.
func (s *GitService) looseMarkdown(
	extLower []string,
	childRepoNames map[string]struct{},
	seen map[string]struct{},
) []model.RecentFile {
	entries, err := os.ReadDir(s.repoPath)
	if err != nil {
		return nil
	}
	var results []model.RecentFile

	add := func(rel string) {
		if _, dup := seen[rel]; dup {
			return
		}
		info, ok := statRegularNonSymlink(filepath.Join(s.repoPath, rel))
		if !ok {
			return
		}
		seen[rel] = struct{}{}
		results = append(results, model.RecentFile{
			Path:      rel,
			Date:      info.ModTime().UTC(),
			Untracked: true,
		})
	}

	for _, entry := range entries {
		name := entry.Name()
		if entry.Type()&os.ModeSymlink != 0 {
			continue
		}
		if entry.Type().IsRegular() {
			if s.matchesExt(name, extLower) {
				add(name)
			}
			continue
		}
		if !entry.IsDir() {
			continue
		}
		if strings.HasPrefix(name, ".") {
			continue
		}
		if _, excluded := s.excludeDirs[name]; excluded {
			continue
		}
		if _, isChild := childRepoNames[name]; isChild {
			continue
		}
		// Non-git subdirectory: walk it for matching files (all untracked).
		s.walkSubdir(filepath.Join(s.repoPath, name), extLower, add)
	}
	return results
}

// walkSubdir walks root (a non-git subdirectory) for files matching extLower,
// pruning hidden and excluded directories and skipping symlinks. Each matching
// file's repoPath-relative path is passed to add.
func (s *GitService) walkSubdir(root string, extLower []string, add func(rel string)) {
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			slog.Debug("git: skipping unreadable path", "path", p, "error", err)
			if d != nil && d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			name := d.Name()
			if p != root && (strings.HasPrefix(name, ".") || s.isExcludedDir(name)) {
				return fs.SkipDir
			}
			// Checked for root too: looseMarkdown hands each top-level
			// directory in as a root of its own, and a clone, a linked
			// worktree, a submodule, or a checkout whose .git is a file can be
			// one of them. Non-git subdirectories must never walk into any
			// repository boundary.
			if IsRepoBoundary(p) {
				return fs.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 {
			return nil
		}
		if !s.matchesExt(d.Name(), extLower) {
			return nil
		}
		rel, rerr := filepath.Rel(s.repoPath, p)
		if rerr != nil {
			return nil
		}
		add(filepath.ToSlash(rel))
		return nil
	})
}

func (s *GitService) isExcludedDir(name string) bool {
	_, ok := s.excludeDirs[name]
	return ok
}
