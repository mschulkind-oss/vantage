//go:build unix

package git

import (
	"os"
	"syscall"
)

// openNonBlock opens path read-only with O_NONBLOCK so opening a FIFO never
// blocks waiting for a writer.
func openNonBlock(path string) (*os.File, error) {
	return os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK, 0)
}

// openRegularNoFollow opens path read-only without following symlinks and
// without blocking on FIFOs.
func openRegularNoFollow(path string) (*os.File, error) {
	return os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
}
