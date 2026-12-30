package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPerfReportResetChecksStatusCode(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/perf/diagnostics":
			_, _ = w.Write([]byte(`{"meta":{"app_version":"dev"}}`))
		case "/api/perf/reset":
			w.WriteHeader(http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	var out, errOut bytes.Buffer
	err := runPerfReport(&out, &errOut, srv.URL, true, false, true, false)
	require.Error(t, err)
}

func TestPerfReportResetWithJSONKeepsStdoutValidJSON(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/perf/diagnostics":
			_, _ = w.Write([]byte(`{"meta":{"app_version":"dev"}}`))
		case "/api/perf/reset":
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	var out, errOut bytes.Buffer
	err := runPerfReport(&out, &errOut, srv.URL, true, false, true, false)
	require.NoError(t, err)

	var decoded map[string]any
	require.NoError(t, json.Unmarshal(out.Bytes(), &decoded), "stdout must be valid JSON: %q", out.String())
	require.Contains(t, errOut.String(), "Performance counters reset.")
}
