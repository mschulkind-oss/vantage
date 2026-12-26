package api

import "testing"

func FuzzIndexRefused(f *testing.F) {
	f.Add([]byte(`{}`))
	f.Add([]byte(`{"index":{"refused":true}}`))
	f.Add([]byte(`{"index":{"refused":false}}`))
	f.Add([]byte(`{"index":{"refused":"nope"}}`))
	f.Add([]byte(`not json`))
	f.Fuzz(func(t *testing.T, data []byte) {
		_ = indexRefused(data)
	})
}
