//go:build !unix

package fs

import "os"

func openNonBlock(path string) (*os.File, error) {
	return os.Open(path)
}
