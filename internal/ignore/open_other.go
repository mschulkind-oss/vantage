//go:build !unix

package ignore

import "os"

func openRegularNoFollow(path string) (*os.File, error) {
	return os.Open(path)
}
