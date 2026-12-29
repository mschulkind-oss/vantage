//go:build unix

package ignore

import (
	"path/filepath"
	"syscall"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestRefusesFIFOIgnoreFileWithoutDeadlock(t *testing.T) {
	t.Cleanup(ClearCache)
	root := t.TempDir()
	require.NoError(t, syscall.Mkfifo(filepath.Join(root, workspaceIgnoreName), 0o644))

	m := GetMatcherWithDefaults(root, true, nil)
	require.False(t, m.IsIgnored("secret.md", false))

	// cacheMu must not be deadlocked after refusing a FIFO.
	m2 := GetMatcherWithDefaults(t.TempDir(), true, nil)
	require.NotNil(t, m2)
}
