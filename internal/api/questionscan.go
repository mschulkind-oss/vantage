package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/perf"
	"github.com/mschulkind-oss/vantage/internal/review"
)

// ScannedQuestion is one question of the shared planning scanner's index: its
// directive id (empty when the scanner assigned it to no question, which is how
// it treats an id two question runs both claim) and the file lines of its unit.
type ScannedQuestion struct {
	ID          string
	UnitLine    int
	UnitEndLine int
	// UnitText is the unit as the rendered page reads it (`unitText`), "" from a
	// checker that does not report it.
	UnitText string
}

// QuestionScanner lists the questions the shared planning scanner finds in the
// repository rooted at root, by repository-relative document path. It is the
// bridge to the one scanner the viewer and the checker share: the server has no
// Markdown parser of its own.
//
// path is the one document the caller asks about. A scanner may answer for that
// document alone or for the whole repository; a caller reads only path's entry.
type QuestionScanner interface {
	Scan(ctx context.Context, root, path string) (map[string][]ScannedQuestion, error)
}

// ScannedDocument is one document of the shared planning scanner's index.
type ScannedDocument struct {
	Questions    []ScannedQuestion
	DirectiveIDs []string
	// Unreadable is true when the scanner listed the path under
	// index.unreadable or index.skipped: the scan is not readable and must
	// prove neither presence nor absence.
	Unreadable bool
}

// DocumentIndexScanner is an optional extension of [QuestionScanner] that also
// reports each document's declared directive ids (including repeated ids,
// whose ScannedQuestion.ID is empty).
type DocumentIndexScanner interface {
	ScanDocuments(ctx context.Context, root, path string) (map[string]ScannedDocument, error)
}

// CLIQuestionScanner runs `vantage-check index --format json --document <path>`
// in the repository root and reads the document's questions from its index.
type CLIQuestionScanner struct {
	// Command is the checker's argv prefix, for example ["vantage-check"].
	Command []string
}

// scanTimeout bounds one scan so a wedged checker cannot hold a review lock.
const scanTimeout = 30 * time.Second

// olderCheckers holds each checker command (its argv joined by NUL) that refused
// --document, so its later scans go straight to the whole project instead of
// paying for a refused run first. A checker upgraded in place is used for one
// document again after a restart.
var olderCheckers sync.Map

// Scan implements [QuestionScanner]. It asks for path alone, which reads one
// file however large the project is; a checker older than --document refuses
// it as an unknown option, and then the whole project is scanned, as before
// --document existed (docs/reference/planning-index.md §13.7).
func (c CLIQuestionScanner) Scan(ctx context.Context, root, path string) (map[string][]ScannedQuestion, error) {
	docs, err := c.ScanDocuments(ctx, root, path)
	if err != nil {
		return nil, err
	}
	out := make(map[string][]ScannedQuestion, len(docs))
	for p, d := range docs {
		out[p] = d.Questions
	}
	return out, nil
}

// ScanDocuments implements [DocumentIndexScanner].
func (c CLIQuestionScanner) ScanDocuments(ctx context.Context, root, path string) (map[string]ScannedDocument, error) {
	if len(c.Command) == 0 {
		return nil, fmt.Errorf("no checker command")
	}
	defer perf.Default.Track(perf.CategoryChecker, "index_scan", "dir", root, "path", path)()
	ctx, cancel := context.WithTimeout(ctx, scanTimeout)
	defer cancel()
	key := strings.Join(c.Command, "\x00")
	if _, older := olderCheckers.Load(key); !older {
		out, errOut, err := c.index(ctx, root, "--document", path)
		if !refusedDocument(err, errOut) {
			return parseIndexDocuments(out, errOut, err)
		}
		olderCheckers.Store(key, struct{}{})
		slog.Warn("api: the checker does not know index --document; every question scan reads the whole project until it is upgraded",
			"checker", c.Command[0])
	}
	return parseIndexDocuments(c.index(ctx, root))
}

// index runs the checker's index command in root with extra arguments, and
// returns its stdout, its stderr and how it exited.
func (c CLIQuestionScanner) index(ctx context.Context, root string, extra ...string) ([]byte, string, error) {
	args := append(append([]string{}, c.Command[1:]...), "index", "--format", "json")
	cmd := exec.CommandContext(ctx, c.Command[0], append(args, extra...)...)
	cmd.Dir = root
	var out, errOut bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errOut
	err := cmd.Run()
	return out.Bytes(), errOut.String(), err
}

// refusedDocument reports whether a run failed because the checker does not
// know --document: a usage exit (2) saying so.
func refusedDocument(err error, stderr string) bool {
	var exit *exec.ExitError
	return errors.As(err, &exit) && exit.ExitCode() == 2 &&
		strings.Contains(stderr, "unknown option for index: --document")
}

// parseIndexDocuments reads each document's questions and directive ids from
// one index run's output.
func parseIndexDocuments(out []byte, errOut string, err error) (map[string]ScannedDocument, error) {
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) && indexRefused(out) {
			return nil, ErrScanRefused
		}
		return nil, fmt.Errorf("%w: %s", err, errOut)
	}
	var parsed struct {
		Index struct {
			Refused   bool `json:"refused"`
			Documents []struct {
				Path         string   `json:"path"`
				DirectiveIDs []string `json:"directiveIds"`
				Questions    []struct {
					ID          *string `json:"id"`
					UnitLine    int     `json:"unitLine"`
					UnitEndLine int     `json:"unitEndLine"`
					UnitText    string  `json:"unitText"`
				} `json:"questions"`
			} `json:"documents"`
			Unreadable []struct {
				Path string `json:"path"`
			} `json:"unreadable"`
			Skipped []struct {
				Path string `json:"path"`
			} `json:"skipped"`
		} `json:"index"`
	}
	if err := json.Unmarshal(out, &parsed); err != nil {
		return nil, err
	}
	if parsed.Index.Refused {
		return nil, ErrScanRefused
	}
	result := map[string]ScannedDocument{}
	for _, d := range parsed.Index.Documents {
		doc := ScannedDocument{DirectiveIDs: d.DirectiveIDs}
		for _, q := range d.Questions {
			id := ""
			if q.ID != nil {
				id = *q.ID
			}
			doc.Questions = append(doc.Questions, ScannedQuestion{ID: id, UnitLine: q.UnitLine, UnitEndLine: q.UnitEndLine, UnitText: q.UnitText})
		}
		result[d.Path] = doc
	}
	for _, u := range parsed.Index.Unreadable {
		doc := result[u.Path]
		doc.Unreadable = true
		result[u.Path] = doc
	}
	for _, s := range parsed.Index.Skipped {
		doc := result[s.Path]
		doc.Unreadable = true
		result[s.Path] = doc
	}
	return result, nil
}

// indexRefused reports whether the checker's JSON says the project was refused.
func indexRefused(out []byte) bool {
	var parsed struct {
		Index struct {
			Refused bool `json:"refused"`
		} `json:"index"`
	}
	return json.Unmarshal(out, &parsed) == nil && parsed.Index.Refused
}

// maxUnitCache bounds the unit cache: one entry per (repository, document,
// content hash), oldest dropped first.
const maxUnitCache = 128

type unitKey struct{ repo, path, hash string }

// DocumentObserver reads a document for a review command and, only when a
// command asks for it, its unique question units from the scanner. Units are
// cached per (repository, path, content hash) — not per card or comment — so a
// document is scanned once per distinct content however many comments are bound.
type inFlightScan struct {
	done chan struct{}
	scan *review.Scan
}

type DocumentObserver struct {
	reviews *review.Store
	scanner QuestionScanner
	now     func() time.Time // the clock of the failed-scan memory; tests replace it

	mu       sync.Mutex
	cache    map[unitKey]*review.Scan
	ordered  []unitKey
	failed   map[unitKey]failedScan
	inFlight map[unitKey]*inFlightScan
}

// failedScanMemory is how long a failed scan of one (repository, path, content
// hash) is remembered, so a checker that keeps failing is not run again on every
// write under the review lock.
const failedScanMemory = 5 * time.Second

type failedScan struct {
	until  time.Time
	reason string
}

// ErrScanRefused is the checker's answer that it would not scan the project
// (more candidate documents than its limit); a refusal, not a missing checker.
var ErrScanRefused = errors.New("the checker refused the scan: over its document limit")

// NewDocumentObserver returns an observer; a nil scanner proves nothing.
func NewDocumentObserver(reviews *review.Store, scanner QuestionScanner) *DocumentObserver {
	return &DocumentObserver{reviews: reviews, scanner: scanner, now: time.Now,
		cache: map[unitKey]*review.Scan{}, failed: map[unitKey]failedScan{}, inFlight: map[unitKey]*inFlightScan{}}
}

// readDocument returns the document's text and content hash, both "" when it
// cannot be read as text.
func readDocument(svc RepoServices, path string) (content, hash string) {
	fc, err := BuildContent(svc.FS, path)
	if err != nil || fc == nil || fc.Encoding == "binary" {
		return "", ""
	}
	return fc.Content, review.ContentHash(fc.Content)
}

// Source is the [review.DocSource] for path in svc: each call reads the
// document afresh, which the store makes after taking the review's lock.
func (d *DocumentObserver) Source(svc RepoServices, path string) review.DocSource {
	return func() *review.Observation {
		content, hash := readDocument(svc, path)
		obs := &review.Observation{Evidence: d.reviews.ObserveDocument(svc.Repo, path, hash), Content: content}
		if hash != "" && d.scanner != nil {
			key := unitKey{svc.Repo, path, hash}
			obs.LoadScan = func() *review.Scan { return d.units(svc, path, content, hash) }
			obs.ScanFailure = func() string { return d.failure(key) }
		}
		return obs
	}
}

// units returns what the scanner proves about content (whose hash is hash), or
// nil when the scan fails or the document changed while it ran. Concurrent
// callers for the same (repository, path, hash) share one scan via inFlight,
// without serializing unrelated keys under a global lock.
func (d *DocumentObserver) units(svc RepoServices, path, content, hash string) *review.Scan {
	key := unitKey{svc.Repo, path, hash}
	d.mu.Lock()
	if u, ok := d.cache[key]; ok {
		d.mu.Unlock()
		return u
	}
	if f, ok := d.failed[key]; ok {
		if d.now().Before(f.until) {
			d.mu.Unlock()
			return nil
		}
		delete(d.failed, key)
	}
	if inf, ok := d.inFlight[key]; ok {
		d.mu.Unlock()
		<-inf.done
		return inf.scan
	}
	inf := &inFlightScan{done: make(chan struct{})}
	d.inFlight[key] = inf
	d.mu.Unlock()

	var result *review.Scan
	defer func() {
		inf.scan = result
		d.mu.Lock()
		delete(d.inFlight, key)
		d.mu.Unlock()
		close(inf.done)
	}()

	var doc ScannedDocument
	var err error
	if ds, ok := d.scanner.(DocumentIndexScanner); ok {
		var docs map[string]ScannedDocument
		docs, err = ds.ScanDocuments(context.Background(), svc.FS.RootPath(), path)
		doc = docs[path]
	} else {
		var scanned map[string][]ScannedQuestion
		scanned, err = d.scanner.Scan(context.Background(), svc.FS.RootPath(), path)
		doc.Questions = scanned[path]
	}
	if err != nil {
		reason := model.ReasonScannerFailed
		if errors.Is(err, ErrScanRefused) {
			reason = model.ReasonScanRefused
		}
		d.remember(key, reason)
		slog.Warn("api: question scan failed; no question ownership is proven", "path", path, "reason", reason, "error", err)
		return nil
	}
	if doc.Unreadable {
		d.remember(key, model.ReasonScannerFailed)
		slog.Warn("api: question scan could not read document; no question ownership is proven", "path", path)
		return nil
	}
	// The scanner read the file itself: only a scan of the very contents we
	// hashed counts, so a write racing the scan proves nothing.
	if _, again := readDocument(svc, path); again != hash {
		d.remember(key, model.ReasonScanRaced)
		return nil
	}
	counts := map[string]int{}
	for _, q := range doc.Questions {
		if q.ID != "" {
			counts[q.ID]++
		}
	}
	units := &review.Scan{Units: map[string]review.Unit{}, Repeated: map[string]bool{}}
	for id, n := range counts {
		if n > 1 {
			units.Repeated[id] = true
		}
	}
	for _, id := range doc.DirectiveIDs {
		if id != "" && counts[id] == 0 {
			units.Repeated[id] = true
		}
	}
	for _, q := range doc.Questions {
		if q.UnitLine > 0 && q.UnitEndLine >= q.UnitLine {
			units.Spans = append(units.Spans, review.Span{StartLine: q.UnitLine, EndLine: q.UnitEndLine})
		}
		if q.ID == "" || counts[q.ID] != 1 {
			continue
		}
		if u, ok := review.BuildUnit(content, q.UnitLine, q.UnitEndLine); ok {
			u.PlainText = q.UnitText
			units.Units[q.ID] = u
		}
	}
	d.mu.Lock()
	d.cache[key] = units
	d.ordered = append(d.ordered, key)
	if len(d.ordered) > maxUnitCache {
		delete(d.cache, d.ordered[0])
		d.ordered = d.ordered[1:]
	}
	d.mu.Unlock()
	result = units
	return units
}

// failure is why a recent scan of key failed, "" when none did (or the memory
// of it has expired).
func (d *DocumentObserver) failure(key unitKey) string {
	d.mu.Lock()
	defer d.mu.Unlock()
	f, ok := d.failed[key]
	if !ok || !d.now().Before(f.until) {
		delete(d.failed, key)
		return ""
	}
	return f.reason
}

func (d *DocumentObserver) remember(key unitKey, reason string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.failed) >= maxUnitCache {
		clear(d.failed)
	}
	d.failed[key] = failedScan{until: d.now().Add(failedScanMemory), reason: reason}
}

func (d *DocumentObserver) cached(key unitKey) (*review.Scan, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()
	u, ok := d.cache[key]
	return u, ok
}

// checkerName is the checker's executable name; releases ship it beside the
// server binary.
const checkerName = "vantage-check"

// NewCLIQuestionScannerFromEnv returns the scanner for the checker found, in
// order, at $VANTAGE_CHECK, as an executable `vantage-check` beside the running
// server executable (where release archives put it), then on PATH; nil when
// there is none (a server-only install from go install or PyPI).
func NewCLIQuestionScannerFromEnv(getenv func(string) string, lookPath func(string) (string, error), executable func() (string, error)) QuestionScanner {
	if bin := getenv("VANTAGE_CHECK"); bin != "" {
		return CLIQuestionScanner{Command: []string{bin}}
	}
	if executable != nil {
		if self, err := executable(); err == nil {
			if resolved, err := filepath.EvalSymlinks(self); err == nil {
				self = resolved
			}
			name := checkerName
			if runtime.GOOS == "windows" {
				name += ".exe"
			}
			neighbour := filepath.Join(filepath.Dir(self), name)
			if info, err := os.Stat(neighbour); err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0o111 != 0 {
				return CLIQuestionScanner{Command: []string{neighbour}}
			}
		}
	}
	if bin, err := lookPath(checkerName); err == nil {
		return CLIQuestionScanner{Command: []string{bin}}
	}
	return nil
}

// ResolveQuestionScanner is [NewCLIQuestionScannerFromEnv] that says, once, at
// startup, what a server without a checker gives up.
func ResolveQuestionScanner(logger *slog.Logger, getenv func(string) string, lookPath func(string) (string, error), executable func() (string, error)) QuestionScanner {
	sc := NewCLIQuestionScannerFromEnv(getenv, lookPath, executable)
	if sc == nil {
		logger.Warn("api: no vantage-check found: question ownership cannot be proven, so per-round before/after " +
			"captures of review comments stop updating (their ownership reads Unknown; existing comments are kept). " +
			"Provide the checker: set VANTAGE_CHECK to its path, put vantage-check next to the vantage binary, or put it on PATH")
	}
	return sc
}
