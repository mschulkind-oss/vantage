//go:build unix

package planning

import (
	"os"
	"syscall"
)

// openRegularNoFollow opens path read-only without following symlinks and
// without blocking on FIFOs.
func openRegularNoFollow(path string) (*os.File, error) {
	return os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
}
