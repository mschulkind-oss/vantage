//go:build !unix

package git

import "os"

func openNonBlock(path string) (*os.File, error) {
	return os.Open(path)
}

func openRegularNoFollow(path string) (*os.File, error) {
	return os.Open(path)
}
