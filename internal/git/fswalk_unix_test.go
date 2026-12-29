//go:build unix

package git

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestIsWorktreeRefusesFIFOWithoutBlocking(t *testing.T) {
	dir := t.TempDir()
	wt := filepath.Join(dir, "fifo-wt")
	require.NoError(t, os.MkdirAll(wt, 0o755))
	require.NoError(t, syscall.Mkfifo(filepath.Join(wt, ".git"), 0o644))

	require.False(t, IsWorktree(wt))
}

func TestReadFileReplaceRefusesFIFOWithoutBlocking(t *testing.T) {
	dir := t.TempDir()
	fifo := filepath.Join(dir, "pipe.md")
	require.NoError(t, syscall.Mkfifo(fifo, 0o644))

	_, err := readFileReplace(fifo)
	require.Error(t, err)
}
