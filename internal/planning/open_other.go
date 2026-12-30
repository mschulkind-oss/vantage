//go:build !unix

package planning

import "os"

func openRegularNoFollow(path string) (*os.File, error) {
	return os.Open(path)
}
