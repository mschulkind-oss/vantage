// Package server is the integrator: it assembles the resolved configuration,
// per-repository services, the shared singletons (review store, bookmark store,
// perf store, live Manager), and the api handlers into a single chi router and runs the
// background lifecycle (file watchers + the refresh loop that discovers new
// repositories and re-warms repo activity).
//
// # What the server owns that the api package cannot
//
// The api package is deliberately repo-agnostic and single-repo only: its
// /repos, /files/all, /recent/all, and /perf/diagnostics handlers cover the
// single-repo case and read one [api.RepoServices] from the request context. The
// server owns everything cross-repo:
//
//   - It builds one git+fs service pair per configured repository (single-repo:
//     one pair keyed by the empty name; daemon: one per [config.RepoConfig]).
//   - Its resolve middleware (resolve.go) injects the right RepoServices into the
//     request context for both the legacy "/api{Pattern}" and multi
//     "/api/r/{repo}{Pattern}" mountings of every [api.ScopeRepo] route. Legacy
//     repo routes 404 in daemon mode; an unknown "/r/{repo}" 404s.
//   - In daemon mode it replaces the api package's single-repo /repos,
//     /files/all, /recent/all, and /perf/diagnostics with fan-out handlers
//     (resolve.go) that aggregate across every repository.
//   - It owns the bookmark store, which is keyed by the vantage invocation
//     rather than by repository, so in daemon mode one list spans every served
//     repo (see [starred.RootKey]). That is why the /starred routes are
//     [api.ScopeGlobal] and have no "/r/{repo}" mounting.
//   - It keeps a repo-activity cache (last commit time per repo) warmed at
//     startup and refreshed on a loop, feeding RepoInfo.last_activity.
//   - The same loop reconciles the served set with the configured source_dirs,
//     so a repository that appears under one after startup is registered,
//     watched and broadcast without a daemon restart — and one whose directory
//     goes away is retired, its watcher closed, its routes 404 until it returns.
//
// # Routing families
//
// All API routes mount under /api with the perf middleware. [api.ScopeGlobal]
// routes mount once; [api.ScopeRepo] routes mount twice (legacy + /r/{repo}).
// The WebSocket lives at GET /api/ws. Everything else falls through to the SPA
// handler, which serves embedded static assets and otherwise returns index.html
// for client-side routing.
package server

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"golang.org/x/sync/errgroup"

	"github.com/mschulkind-oss/vantage/internal/api"
	"github.com/mschulkind-oss/vantage/internal/config"
	"github.com/mschulkind-oss/vantage/internal/fs"
	"github.com/mschulkind-oss/vantage/internal/git"
	"github.com/mschulkind-oss/vantage/internal/live"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/perf"
	"github.com/mschulkind-oss/vantage/internal/repoconfig"
	"github.com/mschulkind-oss/vantage/internal/review"
	"github.com/mschulkind-oss/vantage/internal/spaceid"
	"github.com/mschulkind-oss/vantage/internal/starred"
)

// defaultRefreshInterval is how often the daemon refresh loop runs: it
// reconciles the served repositories with what source_dirs now hold and
// recomputes the repo-activity cache. It mirrors the historical 30s activity
// TTL — the cache always serves (possibly stale) values instantly and the loop
// keeps them fresh — and it bounds how long a repository takes to start or stop
// being served after it appears or disappears.
const defaultRefreshInterval = 30 * time.Second

// activityWarmConcurrency bounds how many repositories warmActivity probes at
// once. Each probe spawns several git processes, so an unbounded fan-out over a
// directory of clones became a thundering herd of git subprocesses against the
// same disk.
const activityWarmConcurrency = 4

// activityReconcileEvery is how many warmActivity passes may reuse watcher
// change counts before one pass probes every repository anyway. At the default
// 30s interval this is ten minutes, which bounds how long a change the watcher
// missed — a failed watcher, an overflowed event queue, a folder the watch
// limit refused — can stay invisible.
const activityReconcileEvery = 20

// repoServices is the server-side bundle for one repository: its name plus the
// git and fs services scoped to it. It is the value the resolve middleware
// converts into an [api.RepoServices] for the request context.
type repoServices struct {
	name string
	git  *git.GitService
	fs   *fs.FileSystemService
	// root is the absolute repository root, used to start a watcher.
	root string
	// loose marks the project holding the Markdown beside a directory of
	// clones (see [config.RepoConfig.Loose]): every walk, the git service and
	// the watcher stop at the repositories below its root, and /repos lists it
	// first.
	loose bool
	// cfg reads this repository's own .vantage.toml — the file vantage-check
	// also reads. Attached here rather than in NewServer because
	// newRepoServices is the only path a repository takes into s.repos, whether
	// configured at construction or discovered by the source-dir loop later;
	// wiring it anywhere else is correct at startup and silently leaves every
	// discovered repository without a config.
	cfg *repoconfig.Config
	// space reads this repository's .vantage/space, the space id a planning
	// link names it by, and its linked worktrees' (see [spaceid.Checkout]).
	// Attached in newRepoServices for the reason cfg is.
	space *spaceid.Checkout
}

// Server is the assembled application. Construct it with [NewServer]; expose its
// router with [Handler]; run its background lifecycle with [Run]; stop it with
// [Shutdown].
type Server struct {
	cfg    *config.Config
	logger *slog.Logger

	router  chi.Router
	manager *live.Manager
	reviews *review.Store
	perf    *perf.Store
	// starred is the bookmark store for this invocation, or nil when the user
	// config dir could not be resolved — bookmarks then answer 503 and
	// everything else keeps working.
	starred *starred.Store

	// refreshInterval is the daemon refresh loop's period. It is
	// [defaultRefreshInterval] in production; tests shorten it to observe a
	// source-dir discovery without waiting out the real one.
	refreshInterval time.Duration

	// reposMu guards repos and order. Both were immutable after construction
	// until source-dir discovery began registering repositories at runtime, so
	// every read goes through repoByName/repoList rather than the maps directly.
	reposMu sync.RWMutex
	// repos holds the per-repository services. Single-repo mode has exactly one
	// entry keyed by the empty string (the sentinel); daemon mode has one entry
	// per configured repo keyed by name. order preserves registration order —
	// configuration order, then discovery order — for stable fan-out output.
	repos map[string]*repoServices
	order []string

	// activity caches the last-activity RepoInfo per repo name (daemon mode). It
	// is read by the /repos override and written by warmActivity.
	//
	// The map is copy-on-write: a reader takes the reference under the lock and
	// then reads the map outside it, so a writer must swap in a new map and
	// never mutate the live one.
	activityMu sync.RWMutex
	activity   map[string]model.RepoInfo
	// activityChanges records, per repo name, the watcher change count at the
	// last activity recompute. warmActivity reuses a repository's cached
	// RepoInfo while its watcher reports no newer change, so a quiet repository
	// costs no walk at all. Guarded by activityMu.
	activityChanges map[string]uint64
	// activityPasses counts warmActivity passes. Every [activityReconcileEvery]
	// passes every repository is probed regardless of its watcher, so a change
	// the watcher never reported cannot leave last_activity stale forever.
	// Guarded by activityMu.
	activityPasses int

	// activitySchedMu guards the per-repository coalescing state for
	// watcher-driven activity probes. activitySem caps concurrent probes at
	// activityWarmConcurrency.
	activitySchedMu  sync.Mutex
	activityInFlight map[string]bool
	activityDirty    map[string]bool
	activitySem      chan struct{}

	// watchersMu guards watchers, which Run fills at startup and the refresh
	// loop adds to and deletes from as repositories come and go.
	watchersMu sync.Mutex
	// watchers are the live file watchers, keyed by repository name, retained so
	// Shutdown can close them all and retireRepos can close exactly one.
	watchers map[string]*live.Watcher

	// wg tracks the goroutines Run starts — one per watcher plus the refresh
	// loop — so Run does not return before they have stopped.
	wg sync.WaitGroup

	// degradedMu guards degraded: every current [model.Degradation], by
	// repository name, then kind. Watchers and git services report into it
	// from their own goroutines; GET /api/degraded reads it.
	degradedMu sync.Mutex
	degraded   map[string]map[string]model.Degradation

	// spaceClashMu guards spaceClashes: for each space id two or more served
	// repositories hold, the set last logged ([Server.noteSpaceClash]).
	spaceClashMu sync.Mutex
	spaceClashes map[string]string
	// timedOutWalks holds, by repository name, the walks whose latest run hit
	// walk_timeout — each by its directory and its gitignored setting (see
	// [git.WalkReport]). A repository's walk_timeout degradation lasts while
	// any is here. Guarded by degradedMu.
	timedOutWalks map[string]map[git.WalkReport]bool

	// watchLimit, when positive, caps every watcher's watches (see
	// [live.Watcher.SetWatchLimit]). Only tests set it, to reach the watch
	// limit without a big tree.
	watchLimit int
	// goos is the platform the banner's advice is for: runtime.GOOS, which
	// tests replace to pin one platform's wording on any host.
	goos string
	// fileBudget is the share of the open-file limit every watcher's watches
	// may hold between them: [live.DefaultFileBudget], which is nil (no budget)
	// except on macOS and the BSDs. Tests replace it with a small one.
	fileBudget *live.FileBudget
	// watcherStart runs one watcher; nil means [live.Watcher.Start]. Only tests
	// set it, to make a watcher fail to start without exhausting a real limit.
	watcherStart func(*live.Watcher, context.Context) error
	// probeActivity probes one repository's activity; nil means
	// [Server.probeRepoActivity]. Only tests set it, to synchronize or inspect
	// concurrent probes deterministically.
	probeActivity func(rs *repoServices, repos []*repoServices) model.RepoInfo
}

// NewServer assembles a Server from a resolved [config.Config]. It constructs
// the per-repository services, the shared review/perf stores and live Manager,
// the api handlers, and the chi router (perf middleware, resolve-wrapped route
// mountings, the /repos|/files/all|/recent/all|/perf/diagnostics daemon
// overrides, the /api/ws WebSocket, and SPA static serving). It does not start
// any background work — call [Server.Run] for that.
func NewServer(cfg *config.Config) (*Server, error) {
	if cfg == nil {
		return nil, fmt.Errorf("server: nil config")
	}
	logger := slog.Default()

	reviewDir, err := config.ReviewDir()
	if err != nil {
		return nil, fmt.Errorf("server: resolving review dir: %w", err)
	}

	s := &Server{
		cfg:             cfg,
		logger:          logger,
		refreshInterval: defaultRefreshInterval,
		manager:         live.NewManager(logger, cfg.AllowedOrigins),
		reviews:         review.NewStore(reviewDir),
		perf:            perf.Default,
		repos:           map[string]*repoServices{},
		watchers:        map[string]*live.Watcher{},
		activity:        map[string]model.RepoInfo{},
		activitySem:     make(chan struct{}, activityWarmConcurrency),
		degraded:        map[string]map[string]model.Degradation{},
		timedOutWalks:   map[string]map[git.WalkReport]bool{},
		goos:            runtime.GOOS,
		fileBudget:      live.DefaultFileBudget(),
	}

	if err := s.buildRepoServices(); err != nil {
		return nil, err
	}

	// Bookmarks are a convenience, not a precondition for serving documents, so
	// a store that cannot be built leaves the routes answering 503 rather than
	// failing startup. Note this cannot rescue an unresolvable home directory:
	// config.ReviewDir above needs one too and has already returned by then.
	// What it does cover is a Config with no root to key on — one assembled in
	// process rather than by the serve/daemon commands.
	if root, err := starred.RootKey(cfg); err != nil {
		logger.Warn("server: bookmarks unavailable", "error", err)
	} else if store, err := starred.DefaultStore(root); err != nil {
		logger.Warn("server: bookmarks unavailable", "error", err)
	} else {
		s.starred = store
	}

	// Color themes are cosmetic, so neither lookup can fail startup: with no
	// themes directory the routes list none, and an unreadable config falls
	// back to the built-in look.
	themesDir, err := config.UserThemesDir()
	if err != nil {
		logger.Warn("server: user themes unavailable", "error", err)
		themesDir = ""
	}
	defaultTheme, err := config.LoadUserTheme()
	if err != nil {
		logger.Warn("server: ignoring configured theme", "error", err)
	}
	// Held to the same charset as a repository's offer, and dropped the same way.
	// Nothing downstream can resolve an id outside it, so the alternative is
	// silence: the browser looks for a theme nobody has, applies none, and a
	// reader who typed `Catppuccin` in their own config is left to guess why the
	// page never changed.
	if defaultTheme != "" && !api.ValidThemeID(defaultTheme) {
		logger.Warn("server: ignoring configured theme", "theme", defaultTheme)
		defaultTheme = ""
	}

	handlers := api.NewHandlers(api.Deps{
		Reviews:         s.reviews,
		Perf:            s.perf,
		Config:          cfg,
		ReviewChanged:   s.broadcastReviewChanged,
		QuestionScanner: api.ResolveQuestionScanner(logger, os.Getenv, exec.LookPath, os.Executable),
		Starred:         s.starred,
		StarredChanged:  s.broadcastStarredChanged,
		Promoted:        s.promoted,
		ThemesDir:       themesDir,
		DefaultTheme:    defaultTheme,
		ThemeDefaults:   s.themeDefaults,
		Degraded:        s.degradedList,
		SpaceRepo:       s.spaceRepo,
	})

	s.router = s.buildRouter(handlers)
	return s, nil
}

// buildRepoServices populates s.repos and s.order. Single-repo mode builds one
// pair keyed by "" from cfg.TargetRepo; daemon mode builds one pair per
// cfg.Repos entry keyed by its name.
func (s *Server) buildRepoServices() error {
	if s.cfg.MultiRepo {
		for _, rc := range s.cfg.Repos {
			s.register(rc)
		}
		return nil
	}
	s.register(config.RepoConfig{Name: "", Path: s.cfg.TargetRepo})
	return nil
}

// register builds and records the services for one repository, returning them.
// It is how every repository enters s.repos — the configured ones at
// construction, the discovered ones from the refresh loop.
func (s *Server) register(rc config.RepoConfig) *repoServices {
	rs := s.newRepoServices(rc)
	s.reposMu.Lock()
	defer s.reposMu.Unlock()
	s.repos[rc.Name] = rs
	s.order = append(s.order, rc.Name)
	return rs
}

// repoByName returns the services for a repository name, or nil when none is
// registered under it.
func (s *Server) repoByName(name string) *repoServices {
	s.reposMu.RLock()
	defer s.reposMu.RUnlock()
	return s.repos[name]
}

// repoList returns the registered repositories in registration order:
// configuration order first, then whatever source-dir discovery has added
// since. The slice is a snapshot, so a fan-out handler iterating it is
// unaffected by a repository registered while the request is in flight.
func (s *Server) repoList() []*repoServices {
	s.reposMu.RLock()
	defer s.reposMu.RUnlock()
	out := make([]*repoServices, 0, len(s.order))
	for _, name := range s.order {
		out = append(out, s.repos[name])
	}
	return out
}

// newRepoServices constructs the git and fs services for one repository,
// applying the config's exclude/walk/ignore options to both, and the
// repository-boundary rule when rc is the loose project.
func (s *Server) newRepoServices(rc config.RepoConfig) *repoServices {
	gitSvc := git.NewService(rc.Path, git.Options{
		ExcludeDirs:    s.cfg.ExcludeDirs,
		WalkTimeout:    s.cfg.WalkTimeout,
		WalkMaxDepth:   s.cfg.WalkMaxDepth,
		UseIgnoreFiles: s.cfg.UseIgnoreFiles,
		StopAtRepos:    rc.Loose,
		OnWalk:         func(r git.WalkReport) { s.walkFinished(rc.Name, r) },
	})
	fsSvc := fs.New(fs.Config{
		RootPath:       rc.Path,
		ExcludeDirs:    s.cfg.ExcludeDirs,
		UseIgnoreFiles: s.cfg.UseIgnoreFiles,
		WalkMaxDepth:   s.cfg.WalkMaxDepth,
		StopAtRepos:    rc.Loose,
	})
	return &repoServices{
		name:  rc.Name,
		git:   gitSvc,
		fs:    fsSvc,
		root:  fsSvc.RootPath(),
		loose: rc.Loose,
		cfg:   repoconfig.New(fsSvc.RootPath()),
		space: spaceid.NewCheckout(fsSvc.RootPath()),
	}
}

// promoted collects the bookmark rows config promotes, across every repository
// this server serves plus the reader's own user-level list.
//
// Wired to api.Deps.Promoted. It runs on every GET /starred, which the viewer
// issues on mount, on reconnect and after every change push — so the cheap path
// has to stay cheap: a literal promote line never lists the repository, and
// ListAllFiles is passed as a closure that only a pattern calls.
func (s *Server) promoted() []starred.Listed {
	var repoRows []starred.Listed
	for _, rs := range s.repoList() {
		settings, err := rs.cfg.Settings()
		if err != nil {
			// Warned, not fatal, and the repository is served as if it had no
			// config: in daemon mode, failing on this would let one
			// contributor's typo take out every other repository here.
			s.logger.Warn("server: ignoring repository config",
				"repo", rs.name, "path", rs.cfg.Path(), "error", err)
			continue
		}
		if settings.IsZero() {
			continue
		}

		// "" is the repo key in single-repo mode — the sentinel Entry uses — and
		// the {repo} segment in daemon mode.
		repoKey := ""
		if s.cfg.MultiRepo {
			repoKey = rs.name
		}
		rows, rejected := starred.Promote(starred.PromoteRequest{
			Repo:       repoKey,
			Root:       rs.root,
			Lines:      settings.Starred.Promote,
			Source:     starred.SourceRepo,
			Candidates: rs.fs.ListAllFiles,
		})
		for _, r := range rejected {
			s.logger.Warn("server: ignoring promoted document",
				"repo", rs.name, "reason", r)
		}
		repoRows = append(repoRows, rows...)
	}

	// The reader's own config beats the repository's on a collision, so it goes
	// first. Their stored bookmarks beat both, and the handler puts those ahead of
	// whatever this returns.
	return starred.MergeListed(s.userPromoted(), repoRows)
}

// spaceRepo answers GET /api/spaces/{id}: the names of the repositories
// holding id ("" in single-repo mode), in registration order. Wired to
// api.Deps.SpaceRepo, which hands it only an id [spaceid.Valid] accepts.
//
// A repository holds the id in its own .vantage/space, or, as a main
// checkout, through one of its linked worktrees ([spaceid.Checkout]); the
// first beats the second, so a worktree served beside its main checkout opens
// for its own links. Each file is stat'ed on every call and re-read only when
// it changed, so a file a checker made a moment ago is found, and one removed
// or rewritten is not held to its old id.
//
// More than one name is a checkout copied whole, .vantage included, or an id
// committed and cloned: nothing in the request can choose between them, so
// all are named, for the page to say so rather than open one that may be the
// wrong one, and the log says it once for each set of names.
func (s *Server) spaceRepo(id string) []string {
	var own, through []string
	for _, rs := range s.repoList() {
		switch rs.space.Holds(id) {
		case spaceid.Own:
			own = append(own, rs.name)
		case spaceid.ThroughWorktree:
			through = append(through, rs.name)
		}
	}
	holders := own
	if len(holders) == 0 {
		holders = through
	}
	s.noteSpaceClash(id, holders)
	return holders
}

// noteSpaceClash logs holders when two or more repositories hold id, once for
// each set of them: a lookup is one per planning link opened, and the same
// link opened again is not news. The set is forgotten once fewer hold it, so
// a clash made again is said again. Only ids that two served repositories
// hold are kept, so there are never more than the repositories served.
func (s *Server) noteSpaceClash(id string, holders []string) {
	s.spaceClashMu.Lock()
	defer s.spaceClashMu.Unlock()
	if len(holders) < 2 {
		delete(s.spaceClashes, id)
		return
	}
	key := strings.Join(holders, "\x00")
	if s.spaceClashes[id] == key {
		return
	}
	if s.spaceClashes == nil {
		s.spaceClashes = make(map[string]string)
	}
	s.spaceClashes[id] = key
	s.logger.Warn("server: projects hold one space id, so a planning link naming it opens none of them; remove .vantage/space in the copy",
		"projects", holders)
}

// themeDefaults collects the color theme each repository offers, keyed the way
// every other repo-keyed map on the wire is: "" in single-repo mode, the
// repository name in daemon mode.
//
// Wired to api.Deps.ThemeDefaults, and shaped like [Server.promoted] because it
// answers the same kind of question about the same file — /themes is a global
// route, so the server walks its repositories from outside rather than a handler
// reaching for a per-repo service that is absent in daemon mode.
//
// A repository only ever *offers* a theme. The reader's stored choice and the
// `theme` key in their own config both outrank it, and the frontend applies that
// order; see docs/reference/color-themes.md.
func (s *Server) themeDefaults() map[string]string {
	out := map[string]string{}
	for _, rs := range s.repoList() {
		settings, err := rs.cfg.Settings()
		if err != nil {
			// Warned, not fatal, exactly as in promoted(): in daemon mode one
			// contributor's typo must not decide what every other repository on
			// the machine is colored in.
			s.logger.Warn("server: ignoring repository config",
				"repo", rs.name, "path", rs.cfg.Path(), "error", err)
			continue
		}
		if settings.Theme == "" {
			continue
		}
		if !api.ValidThemeID(settings.Theme) {
			// Dropped rather than passed on: the browser would store it and then
			// ask for a /themes/{id} that can never answer, and the charset is
			// also what closes path traversal on that route.
			s.logger.Warn("server: ignoring repository theme",
				"repo", rs.name, "path", rs.cfg.Path(), "theme", settings.Theme)
			continue
		}

		// "" is the repo key in single-repo mode — the sentinel Entry uses — and
		// the {repo} segment in daemon mode.
		repoKey := ""
		if s.cfg.MultiRepo {
			repoKey = rs.name
		}
		out[repoKey] = settings.Theme
	}
	return out
}

// userPromoted resolves the reader's own `[starred] promote` list against every
// repository this server serves.
//
// Their list travels with them rather than with a project, so it is applied per
// repository — which is also why its literals are existence-filtered. "Always
// star my roadmap" means "if there is one"; without the filter a single line
// would carry a phantom row into every project that has no roadmap.
//
// Read in both modes on purpose. Serve mode has never opened a config file —
// cmd/vantage/serve.go is Defaults, ApplyEnv, flags — so reading it only in
// daemon mode would leave the motivating use case dead in the mode most people
// use.
func (s *Server) userPromoted() []starred.Listed {
	user, err := config.LoadUserStarred()
	if err != nil {
		s.logger.Warn("server: ignoring the user bookmark list", "error", err)
		return nil
	}
	if len(user.Promote) == 0 {
		return nil
	}

	var rows []starred.Listed
	for _, rs := range s.repoList() {
		repoKey := ""
		if s.cfg.MultiRepo {
			repoKey = rs.name
		}
		got, rejected := starred.Promote(starred.PromoteRequest{
			Repo:          repoKey,
			Root:          rs.root,
			Lines:         user.Promote,
			Source:        starred.SourceUserConfig,
			Candidates:    rs.fs.ListAllFiles,
			RequireExists: true,
		})
		for _, r := range rejected {
			s.logger.Warn("server: ignoring an entry in the user bookmark list",
				"repo", rs.name, "reason", r)
		}
		rows = append(rows, got...)
	}
	return rows
}

// buildRouter wires the chi router: the perf middleware on /api, the WebSocket,
// every api route (resolve-wrapped, with daemon overrides), and the SPA handler.
func (s *Server) buildRouter(handlers *api.Handlers) chi.Router {
	r := chi.NewRouter()

	// Security headers on every response, mirroring the historical middleware.
	r.Use(securityHeaders)

	r.Route("/api", func(api chi.Router) {
		api.Use(perf.Middleware(s.perf))
		api.Use(s.modeHeader)

		// WebSocket: mounted before the catch-all API routes. The live package
		// owns this endpoint; warm is our cache-warm closure.
		api.Get("/ws", s.manager.Handler(s.warmFunc()))

		s.mountAPIRoutes(api, handlers)
	})

	// Everything else is the SPA: static assets, else index.html.
	spa := s.spaHandler()
	r.NotFound(spa)
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
			writeJSONError(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		spa(w, r)
	})

	return r
}

// ModeHeader names the response header every API response carries to say
// which kind of server answered: "daemon" for `vantage daemon`, the background
// service install-service sets up, and "serve" for a foreground `vantage
// serve`. A split serve lists real project names at /repos just as the daemon
// does, so this is what lets `serve`'s startup tip tell the service from a
// foreground server that happens to hold its port.
const ModeHeader = "X-Vantage-Mode"

// modeHeader sets [ModeHeader]. A config read from a file is the daemon's:
// only `vantage daemon` loads one.
func (s *Server) modeHeader(next http.Handler) http.Handler {
	mode := "serve"
	if s.cfg.ConfigPath != "" {
		mode = "daemon"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set(ModeHeader, mode)
		next.ServeHTTP(w, r)
	})
}

// mountAPIRoutes mounts every [api.Route] onto the /api subrouter. ScopeGlobal
// routes mount once; ScopeRepo routes mount both the legacy form and the
// /r/{repo} form, each wrapped by the resolve middleware. In daemon mode the
// four cross-repo globals are replaced by server fan-out handlers.
func (s *Server) mountAPIRoutes(r chi.Router, handlers *api.Handlers) {
	overrides := s.daemonOverrides()

	for _, rt := range handlers.Routes() {
		handler := rt.Handler
		if override, ok := overrides[rt.Pattern]; ok {
			handler = override
		}

		switch rt.Scope {
		case api.ScopeGlobal:
			// Global routes still pass through resolve so single-repo services
			// land in context for the api package's single-repo globals
			// (/files/all, /recent/all, /perf/diagnostics?include_shape).
			r.Method(rt.Method, rt.Pattern, s.resolveGlobal(handler))

		case api.ScopeRepo:
			// Legacy single-repo mounting: "/api{Pattern}". 404 in daemon mode.
			r.Method(rt.Method, rt.Pattern, s.resolveLegacy(handler))
			// Multi mounting: "/api/r/{repo}{Pattern}".
			r.Method(rt.Method, "/r/{repo}"+rt.Pattern, s.resolveRepo(handler))
		}
	}
}

// daemonOverrides returns the per-pattern handler replacements active only in
// daemon mode: the cross-repo /repos, /files/all, /recent/all, and
// /perf/diagnostics fan-out handlers. In single-repo mode it returns an empty
// map and the api package's own handlers are used.
func (s *Server) daemonOverrides() map[string]http.HandlerFunc {
	if !s.cfg.MultiRepo {
		return nil
	}
	return map[string]http.HandlerFunc{
		"/repos":            s.handleReposMulti,
		"/files/all":        s.handleFilesAllMulti,
		"/recent/all":       s.handleRecentAllMulti,
		"/perf/diagnostics": s.handlePerfDiagnosticsMulti,
	}
}

// reviewChangedMessage is the push sent when a review command or delivery
// mutates review state, mirroring the watcher's filesChangedMessage. Repo is
// intentionally not omitempty: the frontend matches it against its current
// repo, and the single-repo sentinel is the empty string, not an absent key.
type reviewChangedMessage struct {
	Type string `json:"type"`
	Repo string `json:"repo"`
	Path string `json:"path"`
}

// reposChangedMessage is the push sent when the set of served repositories
// changes, naming what came and what went. The browser's repository list is
// fetched from /api/repos, so the message is a "refetch that" signal; the names
// ride along for the log line on the other side, not as a list to merge in.
//
// Both fields are always present (empty rather than absent) so a reader never
// has to distinguish "none" from "not stated".
type reposChangedMessage struct {
	Type    string   `json:"type"`
	Added   []string `json:"added"`
	Removed []string `json:"removed"`
}

// broadcastReposChanged pushes repos_changed, normalizing nil name slices to
// empty ones so the message shape does not depend on which half fired.
func (s *Server) broadcastReposChanged(added, removed []string) {
	if added == nil {
		added = []string{}
	}
	if removed == nil {
		removed = []string{}
	}
	s.manager.Broadcast(reposChangedMessage{Type: "repos_changed", Added: added, Removed: removed})
}

// broadcastReviewChanged pushes a review_changed message through the live hub.
// It is the api package's Deps.ReviewChanged, invoked after every successful
// review command so open browsers reload the document's review state.
func (s *Server) broadcastReviewChanged(repo, path string) {
	s.manager.Broadcast(reviewChangedMessage{Type: "review_changed", Repo: repo, Path: path})
}

// starredChangedMessage is the push sent after a bookmark is added or removed.
// It carries no payload: the list is per-invocation and global, so every
// browser refetches /api/starred rather than merging a delta — which also means
// two near-simultaneous mutations cannot leave anyone holding a list nobody has.
type starredChangedMessage struct {
	Type string `json:"type"`
}

// broadcastStarredChanged pushes starred_changed through the live hub. It is
// the api package's Deps.StarredChanged, and it is what keeps several open
// browsers showing the same bookmarks.
func (s *Server) broadcastStarredChanged() {
	s.manager.Broadcast(starredChangedMessage{Type: "starred_changed"})
}

// warmFunc returns the cache-warm closure handed to the WebSocket Handler. On
// the 0->1 connection transition it refreshes the repo-activity cache (daemon
// mode) so the next /api/repos is instant, mirroring the historical warm.
func (s *Server) warmFunc() live.WarmFunc {
	return func(ctx context.Context) {
		if !s.cfg.MultiRepo {
			return
		}
		s.warmActivity(ctx)
	}
}

// Handler returns the assembled http.Handler. It is safe to serve concurrently
// and is the value cmd hands to its http.Server.
func (s *Server) Handler() http.Handler {
	return s.router
}

// Run starts the background lifecycle — one live.Watcher per repository plus the
// refresh loop (daemon mode) — and blocks until ctx is canceled. It returns
// ctx.Err() on cancellation. Watchers and the loop are torn down before Run
// returns. Serving HTTP is the caller's responsibility (cmd owns the
// http.Server); Run only drives the realtime/background machinery.
func (s *Server) Run(ctx context.Context) error {
	// Warm the activity cache before accepting the first /repos so it is instant.
	if s.cfg.MultiRepo {
		s.warmActivity(ctx)
	}

	for _, rs := range s.repoList() {
		s.startWatcher(ctx, rs)
	}

	if s.cfg.MultiRepo {
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			s.refreshLoop(ctx)
		}()
	}

	<-ctx.Done()
	s.wg.Wait()
	return ctx.Err()
}

// startWatcher starts the live watcher for one repository and tracks it, so
// Shutdown can close it and Run can wait for it. A watcher that cannot be
// created is logged and skipped: the repository stays served over HTTP, it just
// does not push live updates. It is called for every repository Run finds at
// startup and for every one the refresh loop discovers afterwards.
func (s *Server) startWatcher(ctx context.Context, rs *repoServices) {
	w, err := live.NewWatcher(rs.root, rs.name, s.manager, s.reviews, s.cfg.UseIgnoreFiles, s.logger, s.cfg.WatcherIgnoreDefaults)
	if err != nil {
		s.logger.Warn("server: failed to start watcher", "repo", rs.name, "root", rs.root, "error", err)
		s.watcherFailed(rs.name, err)
		return
	}
	w.SetStopAtRepos(rs.loose)
	w.SetDegradedHandler(s.reportDegraded)
	if s.cfg.MultiRepo {
		w.SetActivityHandler(func(repo string, _ uint64) {
			s.scheduleActivityProbe(ctx, repo)
		})
	}
	if s.watchLimit > 0 {
		w.SetWatchLimit(s.watchLimit)
	}
	if s.fileBudget != nil {
		w.SetFileBudget(s.fileBudget)
	}
	s.watchersMu.Lock()
	s.watchers[rs.name] = w
	s.watchersMu.Unlock()

	start := s.watcherStart
	if start == nil {
		start = (*live.Watcher).Start
	}
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		// Start blocks until ctx is canceled; its ctx.Err() return is the
		// expected shutdown path, not a failure worth logging.
		if err := start(w, ctx); err != nil && !errors.Is(err, ctx.Err()) {
			s.logger.Warn("server: watcher stopped with error", "repo", rs.name, "error", err)
			s.watcherFailed(rs.name, err)
		}
	}()
}

// watcherFailed reports that repo's watcher stopped or never started, which
// leaves the whole project without live reload. The usual cause on Linux is the
// system's limit on inotify instances: a directory of clones takes one per
// clone, and the kernel's default of 128 per user is shared with every other
// program the user runs. On macOS a watcher's kqueue is one more open file, so
// there it is the open-file limit, which every watched file counts against.
func (s *Server) watcherFailed(repo string, err error) {
	msg := "Live reload is off for this whole project: its file watcher could not start"
	outOfFiles := errors.Is(err, syscall.EMFILE) || errors.Is(err, syscall.ENFILE) || strings.Contains(err.Error(), "too many open files")
	switch {
	case !outOfFiles:
		msg += " (" + err.Error() + "). Restart Vantage once that is fixed."
	case s.goos == "linux":
		msg += ", because the system's limit on file watchers was reached. " +
			"Raise it (on Linux, fs.inotify.max_user_instances), then restart Vantage."
	default:
		msg += ", because the system's limit on open files was reached, and every watched file takes one. " +
			"Raise it (on macOS, sysctl kern.maxfilesperproc), or list the biggest folders in .vantageignore, then restart Vantage."
	}
	s.reportDegraded(model.Degradation{Repo: repo, Kind: model.DegradationWatcherFailed, Path: ".", Message: msg})
}

// Shutdown closes the live watchers and active WebSocket connections. It is
// idempotent and safe to call after Run has returned. The HTTP server is owned
// and shut down by cmd; Shutdown only releases the realtime resources this
// package created.
func (s *Server) Shutdown(_ context.Context) error {
	if s.manager != nil {
		s.manager.CloseAll()
	}
	s.watchersMu.Lock()
	defer s.watchersMu.Unlock()
	for _, w := range s.watchers {
		_ = w.Close()
	}
	return nil
}

// refreshLoop runs the daemon's periodic maintenance until ctx is canceled:
// reconcile the served repositories with what the source dirs now hold, then
// recompute last-activity for whatever survived. Reconciliation runs first so a
// repository found this pass is warmed by the same pass and reaches the browser
// with its last_activity already populated.
//
// Retiring precedes discovering so a name freed by a departing repository is
// available to one arriving in the same pass. The other order hands the arrival
// a "-2" suffix it then keeps for good, while the name it wanted sits unused.
func (s *Server) refreshLoop(ctx context.Context) {
	ticker := time.NewTicker(s.refreshInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			removed := s.retireRepos()
			added := s.discoverRepos(ctx)
			s.warmActivity(ctx)
			if len(added) > 0 || len(removed) > 0 {
				s.refreshLooseClones()
				s.broadcastReposChanged(added, removed)
			}
		}
	}
}

// discoverRepos rescans source_dirs and serves every repository that has
// appeared since the last pass, returning their names. Each one is registered,
// given a watcher, and thereafter indistinguishable from a configured repo.
//
// This is what makes `git clone` into a source dir enough: the scan at startup
// was previously the only one, so a directory created afterwards stayed unseen
// until the daemon was restarted.
//
// It pairs with [Server.retireRepos], which drops the ones that have gone away.
func (s *Server) discoverRepos(ctx context.Context) []string {
	if !s.cfg.MultiRepo || len(s.cfg.SourceDirs) == 0 {
		return nil
	}
	// DiscoverReposFromSourceDirs appends to cfg.Repos and resolves name
	// collisions against what is already there, so it returns only repos this
	// pass is the first to see.
	added := s.cfg.DiscoverReposFromSourceDirs()
	if len(added) == 0 {
		return nil
	}

	names := make([]string, 0, len(added))
	for _, rc := range added {
		s.logger.Info("server: discovered repository", "repo", rc.Name, "path", rc.Path)
		s.startWatcher(ctx, s.register(rc))
		names = append(names, rc.Name)
	}
	return names
}

// retireRepos stops serving every discovered repository whose directory has
// gone away, returning their names. Each one is unregistered and its watcher
// closed, so its routes 404 from the next request on.
//
// That 404 is the point rather than a cost: a browser reading one of its
// documents is told the repository is gone the moment it goes, and told again
// — by the repos_changed that follows the next discovery — when it comes back,
// at which point the page loads the document it was on. Keeping a dead
// repository listed instead would leave the sidebar advertising something whose
// every request already fails, with nothing to announce its return.
//
// Only repos the source-dir scan invented are eligible; see
// [config.Config.PruneMissingDiscoveredRepos] for why an explicit [[repos]]
// entry is never retired.
func (s *Server) retireRepos() []string {
	if !s.cfg.MultiRepo || len(s.cfg.SourceDirs) == 0 {
		return nil
	}
	removed := s.cfg.PruneMissingDiscoveredRepos()
	if len(removed) == 0 {
		return nil
	}

	names := make([]string, 0, len(removed))
	for _, rc := range removed {
		s.logger.Info("server: retired repository; its directory is gone",
			"repo", rc.Name, "path", rc.Path)
		s.unregister(rc.Name)
		s.handToLooseProject(rc.Path)
		names = append(names, rc.Name)
	}
	return names
}

// handToLooseProject has the loose project holding dir — a clone just
// retired — watch it, in case it is still there as a plain folder, a clone
// that lost its .git. The loose project lists such a folder's files at once,
// but its watcher never entered the clone and heard nothing from inside it
// (docs/reference/serve-clones-directory.md §4.2). A directory that is gone is left
// alone by the watcher.
func (s *Server) handToLooseProject(dir string) {
	for _, rs := range s.repoList() {
		if !rs.loose || filepath.Dir(dir) != rs.root {
			continue
		}
		s.watchersMu.Lock()
		w := s.watchers[rs.name]
		s.watchersMu.Unlock()
		if w != nil {
			w.Rescan(dir)
		}
	}
}

// unregister removes a repository's services and closes its watcher. The
// watcher's goroutine ends on its own: closing the fsnotify watcher closes the
// event channel, which is one of the two ways Start returns.
//
// In-flight requests already holding the services finish against them; the
// services are plain structs over a path, so a request that was mid-read when
// the directory vanished fails the same way it would have anyway.
func (s *Server) unregister(name string) {
	s.reposMu.Lock()
	delete(s.repos, name)
	s.order = slices.DeleteFunc(s.order, func(n string) bool { return n == name })
	// A retired repository's limits are no longer anyone's concern; one that
	// returns reports afresh. Clearing under both locks prevents an in-flight
	// reportDegraded or walkFinished from re-inserting the retired repo.
	s.degradedMu.Lock()
	delete(s.degraded, name)
	delete(s.timedOutWalks, name)
	s.degradedMu.Unlock()
	s.reposMu.Unlock()

	s.watchersMu.Lock()
	if w, ok := s.watchers[name]; ok {
		_ = w.Close()
		delete(s.watchers, name)
	}
	s.watchersMu.Unlock()

	// Copy-on-write, per the invariant on the field: readers are holding this
	// map without the lock.
	s.activityMu.Lock()
	next := maps.Clone(s.activity)
	delete(next, name)
	s.activity = next
	delete(s.activityChanges, name)
	s.activityMu.Unlock()
}

// degradedChangedMessage is the push sent when a project first reports a
// kind of [model.Degradation]; the browser refetches GET /api/degraded. Repo is
// not omitempty, for the same reason as on reviewChangedMessage.
type degradedChangedMessage struct {
	Type string `json:"type"`
	Repo string `json:"repo"`
}

// reportDegraded records d — adding the banner's sentence — as its project's
// current degradation of that kind, replacing any earlier report of it (a
// watcher reports again with every refused watch, so the count grows). The
// first report of a kind for a project is logged and pushed as
// degraded_changed, and so is each report whose count has doubled since the
// last push; the rest only update what the next fetch returns. A thousand
// refused watches are eleven pushes, not a thousand, and the count a banner
// shows is never behind by more than half.
func (s *Server) reportDegraded(d model.Degradation) {
	if d.Message == "" {
		d.Message = degradationMessageFor(s.goos, d, s.cfg)
	}
	s.reposMu.RLock()
	if _, active := s.repos[d.Repo]; !active {
		s.reposMu.RUnlock()
		return
	}
	s.degradedMu.Lock()
	broadcast, logFirst := s.recordDegradedLocked(d)
	s.degradedMu.Unlock()
	s.reposMu.RUnlock()
	if logFirst {
		s.logger.Warn("server: project is degraded", "repo", d.Repo, "kind", d.Kind, "path", d.Path, "message", d.Message)
	}
	if broadcast {
		s.manager.Broadcast(degradedChangedMessage{Type: "degraded_changed", Repo: d.Repo})
	}
}

// recordDegradedLocked updates s.degraded[d.Repo][d.Kind] while s.degradedMu
// is held. It reports whether the caller should broadcast degraded_changed and
// log the first sighting.
func (s *Server) recordDegradedLocked(d model.Degradation) (broadcast, logFirst bool) {
	kinds := s.degraded[d.Repo]
	if kinds == nil {
		kinds = map[string]model.Degradation{}
		s.degraded[d.Repo] = kinds
	}
	prev, seen := kinds[d.Kind]
	kinds[d.Kind] = d
	switch {
	case !seen:
		return true, true
	case d.Count > prev.Count && d.Count&(d.Count-1) == 0:
		// A power of two: the count has doubled since the last push.
		return true, false
	default:
		return false, false
	}
}

// walkFinished records how one of repo's untracked-file walks ended. A
// timeout is reported as a degradation. A walk that finished takes back its
// own earlier timeout, and once no walk of repo's is left timed out, the
// degradation goes, with a degraded_changed push so the banner goes without a
// reload. Walks are told apart by directory and by gitignored setting (see
// [git.WalkReport]), so another child repository's walk finishing, or that of
// a reader who hides gitignored files, clears nothing.
func (s *Server) walkFinished(repo string, r git.WalkReport) {
	walk := r
	walk.TimedOut = false
	if r.TimedOut {
		s.reposMu.RLock()
		if _, active := s.repos[repo]; !active {
			s.reposMu.RUnlock()
			return
		}
		s.degradedMu.Lock()
		if s.timedOutWalks[repo] == nil {
			s.timedOutWalks[repo] = map[git.WalkReport]bool{}
		}
		s.timedOutWalks[repo][walk] = true
		d := model.Degradation{Repo: repo, Kind: model.DegradationWalkTimeout}
		d.Message = degradationMessageFor(s.goos, d, s.cfg)
		broadcast, logFirst := s.recordDegradedLocked(d)
		s.degradedMu.Unlock()
		s.reposMu.RUnlock()
		if logFirst {
			s.logger.Warn("server: project is degraded", "repo", d.Repo, "kind", d.Kind, "path", d.Path, "message", d.Message)
		}
		if broadcast {
			s.manager.Broadcast(degradedChangedMessage{Type: "degraded_changed", Repo: d.Repo})
		}
		return
	}
	s.degradedMu.Lock()
	delete(s.timedOutWalks[repo], walk)
	cleared := false
	if len(s.timedOutWalks[repo]) == 0 {
		_, cleared = s.degraded[repo][model.DegradationWalkTimeout]
		delete(s.degraded[repo], model.DegradationWalkTimeout)
	}
	s.degradedMu.Unlock()
	if cleared {
		s.manager.Broadcast(degradedChangedMessage{Type: "degraded_changed", Repo: repo})
	}
}

// degradedList returns every current degradation, ordered by repository and
// kind so the response is stable. It is api.Deps.Degraded.
func (s *Server) degradedList() []model.Degradation {
	s.degradedMu.Lock()
	defer s.degradedMu.Unlock()
	out := []model.Degradation{}
	for _, kinds := range s.degraded {
		for _, d := range kinds {
			out = append(out, d)
		}
	}
	slices.SortFunc(out, func(a, b model.Degradation) int {
		if c := strings.Compare(a.Repo, b.Repo); c != 0 {
			return c
		}
		return strings.Compare(a.Kind, b.Kind)
	})
	return out
}

// degradationMessageFor is the sentence the banner shows for d: what is
// degraded, and the setting that fixes it on goos.
func degradationMessageFor(goos string, d model.Degradation, cfg *config.Config) string {
	switch d.Kind {
	case model.DegradationWatchLimit:
		where := "for part of this project"
		switch d.Path {
		case "":
		case ".":
			where = "for this whole project"
		default:
			where = "below " + d.Path
		}
		// Past the root, nothing is watched anyway, so a count adds nothing;
		// and with no folder named, there is none to count beyond.
		if more := d.Count - 1; d.Path != "." && d.Path != "" && more == 1 {
			where += " and 1 more folder"
		} else if d.Path != "." && d.Path != "" && more > 1 {
			where += fmt.Sprintf(" and %d more folders", more)
		}
		if goos == "linux" {
			return "Live reload is off " + where + ": the system's limit on watched folders was reached. " +
				"Raise it (on Linux, fs.inotify.max_user_watches), or list the biggest folders in .vantageignore."
		}
		// kqueue, on macOS and the BSDs, holds a descriptor for every watched
		// directory and every file in it: its limit is the open-file limit, of
		// which the watchers may spend a share (see [live.FileBudget]).
		return "Live reload is off " + where + ": watching more would use up the files Vantage may keep open, and every watched file takes one. " +
			"Raise the open-file limit (on macOS, sysctl kern.maxfilesperproc), or list the biggest folders in .vantageignore."
	case model.DegradationWalkTimeout:
		return fmt.Sprintf("Recent files may be missing untracked documents: finding them took longer than walk_timeout (%s). "+
			"Raise walk_timeout, or list the biggest folders in .vantageignore.", cfg.WalkTimeout)
	default:
		return d.Kind
	}
}

// repoInfo is rs's entry in /repos without its last activity: the name, and
// for the loose project its pin and the project behind each clone directory
// inside it (see [Server.cloneProjects]). repos is every served repository.
func (s *Server) repoInfo(rs *repoServices, repos []*repoServices) model.RepoInfo {
	info := model.RepoInfo{Name: rs.name, Pinned: rs.loose}
	if rs.loose {
		info.Clones = cloneProjects(rs, repos)
	}
	return info
}

// cloneProjects maps each directory directly inside the loose project's root
// that another served project is rooted at — a clone, reached by its own name
// or through a symlink that resolves to it — to that project's name, or nil when
// there is none. The loose project refuses every path inside those
// directories (docs/reference/serve-clones-directory.md §4.3); this is what lets the
// viewer send a loose note's link into a clone to the clone's own project. It
// costs one directory listing, which the discovery rescan pays already.
func cloneProjects(loose *repoServices, repos []*repoServices) map[string]string {
	byRoot := make(map[string]string, len(repos))
	for _, rs := range repos {
		if rs != loose {
			byRoot[rs.root] = rs.name
		}
	}
	entries, err := os.ReadDir(loose.root)
	if err != nil {
		return nil
	}
	var out map[string]string
	for _, e := range entries {
		resolved, err := filepath.EvalSymlinks(filepath.Join(loose.root, e.Name()))
		if err != nil {
			continue
		}
		if name, ok := byRoot[resolved]; ok {
			if out == nil {
				out = map[string]string{}
			}
			out[e.Name()] = name
		}
	}
	return out
}

// shouldProbeActivity reports whether warmActivity must recompute a
// repository's RepoInfo rather than reuse the cached one. A repository with no
// watcher, with no cached entry, or whose watcher has flushed a change since
// the last recompute is always probed; reconcile forces every repository to be
// probed on its pass. Extracted so the gate can be tested without a live
// watcher.
func shouldProbeActivity(cached bool, seenChanges, currentChanges uint64, hasWatcher, reconcile bool) bool {
	if reconcile || !cached || !hasWatcher {
		return true
	}
	return seenChanges != currentChanges
}

type activityProbeResult struct {
	name       string
	info       model.RepoInfo
	changes    uint64
	hasWatcher bool
}

// scheduleActivityProbe queues a non-blocking, per-repository coalesced
// last-activity probe. If a probe for repo is already queued or in flight, it
// records that another change arrived so repo is re-probed once after the
// current probe finishes rather than spawning duplicate concurrent probes or
// dropping the later change.
func (s *Server) scheduleActivityProbe(ctx context.Context, repo string) {
	if !s.cfg.MultiRepo || ctx.Err() != nil {
		return
	}
	s.activitySchedMu.Lock()
	if s.activityInFlight[repo] {
		if s.activityDirty == nil {
			s.activityDirty = make(map[string]bool)
		}
		s.activityDirty[repo] = true
		s.activitySchedMu.Unlock()
		return
	}
	if s.activityInFlight == nil {
		s.activityInFlight = make(map[string]bool)
	}
	s.activityInFlight[repo] = true
	delete(s.activityDirty, repo)
	if s.activitySem == nil {
		s.activitySem = make(chan struct{}, activityWarmConcurrency)
	}
	sem := s.activitySem
	s.activitySchedMu.Unlock()

	s.wg.Add(1)
	go s.runActivityProbeLoop(ctx, repo, sem)
}

func (s *Server) runActivityProbeLoop(ctx context.Context, repo string, sem chan struct{}) {
	defer s.wg.Done()
	for {
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			s.clearActivityInFlight(repo)
			return
		}
		if ctx.Err() != nil {
			<-sem
			s.clearActivityInFlight(repo)
			return
		}

		s.probeAndMergeRepo(repo)
		<-sem

		s.activitySchedMu.Lock()
		if ctx.Err() != nil || !s.activityDirty[repo] {
			delete(s.activityInFlight, repo)
			delete(s.activityDirty, repo)
			s.activitySchedMu.Unlock()
			return
		}
		delete(s.activityDirty, repo)
		s.activitySchedMu.Unlock()
	}
}

func (s *Server) clearActivityInFlight(repo string) {
	s.activitySchedMu.Lock()
	delete(s.activityInFlight, repo)
	delete(s.activityDirty, repo)
	s.activitySchedMu.Unlock()
}

func (s *Server) probeAndMergeRepo(repo string) {
	rs := s.repoByName(repo)
	if rs == nil {
		return
	}
	// Capture the watcher change count before running RecentsUnreported so a
	// save arriving while the probe is in flight leaves the recorded count
	// behind and still triggers a follow-up update.
	changes, hasWatcher := s.watcherChanges(repo)
	repos := s.repoList()
	info := s.runRepoProbe(rs, repos)
	s.mergeActivity(activityProbeResult{
		name:       repo,
		info:       info,
		changes:    changes,
		hasWatcher: hasWatcher,
	})
}

func (s *Server) runRepoProbe(rs *repoServices, repos []*repoServices) model.RepoInfo {
	if s.probeActivity != nil {
		return s.probeActivity(rs, repos)
	}
	return s.probeRepoActivity(rs, repos)
}

func (s *Server) probeRepoActivity(rs *repoServices, repos []*repoServices) model.RepoInfo {
	info := s.repoInfo(rs, repos)
	// Unreported: this walk's result is nobody's list of files, so its
	// timeout is no reader's (see TestTheActivityWarmReportsNoWalkTimeout).
	//
	// Gitignored files are excluded. An ignored document is one no reader
	// can be shown, so it must not make a repository look active, and the
	// walk that found it was the one reading node_modules.
	if recents := rs.git.RecentsUnreported(1, nil, true, false); len(recents) > 0 {
		t := recents[0].Date.UTC()
		info.LastActivity = &t
	}
	return info
}

// mergeActivity merges probed RepoInfo results into s.activity using
// copy-on-write under s.activityMu. It refuses to write back any repository
// retired while its probe was in flight, preserves existing entries for
// repositories not in updates (never clobbering a newer watcher-driven update
// when warmActivity skips a repository), and refuses to overwrite a newer
// watcher change count.
func (s *Server) mergeActivity(updates ...activityProbeResult) int {
	s.reposMu.RLock()
	defer s.reposMu.RUnlock()
	s.activityMu.Lock()
	defer s.activityMu.Unlock()

	next := maps.Clone(s.activity)
	if next == nil {
		next = make(map[string]model.RepoInfo, len(updates))
	}
	for name := range next {
		if _, ok := s.repos[name]; !ok {
			delete(next, name)
		}
	}
	if s.activityChanges == nil {
		s.activityChanges = make(map[string]uint64)
	}
	for _, u := range updates {
		if _, ok := s.repos[u.name]; !ok {
			continue
		}
		if seen, ok := s.activityChanges[u.name]; ok && u.hasWatcher && u.changes < seen {
			continue
		}
		next[u.name] = u.info
		if u.hasWatcher {
			s.activityChanges[u.name] = u.changes
		}
	}
	s.activity = next
	return len(next)
}

// refreshLooseClones recomputes the clones map for every loose project in
// s.activity without re-walking its Markdown files. Called when repositories
// are added or removed so /api/repos serves an accurate clones map before
// repos_changed is broadcast, even when the loose project's own watcher has
// not reported a change.
func (s *Server) refreshLooseClones() {
	repos := s.repoList()
	var hasLoose bool
	for _, rs := range repos {
		if rs.loose {
			hasLoose = true
			break
		}
	}
	if !hasLoose {
		return
	}

	s.reposMu.RLock()
	defer s.reposMu.RUnlock()
	s.activityMu.Lock()
	defer s.activityMu.Unlock()

	next := maps.Clone(s.activity)
	if next == nil {
		return
	}
	for _, rs := range repos {
		if !rs.loose {
			continue
		}
		if _, ok := s.repos[rs.name]; !ok {
			continue
		}
		info, ok := next[rs.name]
		if !ok {
			continue
		}
		info.Clones = cloneProjects(rs, repos)
		next[rs.name] = info
	}
	s.activity = next
}

// warmActivity recomputes last-activity for the repositories whose watchers
// report a change since the last pass (or that lack a watcher, lack a cached
// entry, or hit the reconciliation backstop) and merges them atomically. A
// repo whose probe fails keeps a name-only RepoInfo (last_activity null). It is
// a no-op in single-repo mode.
func (s *Server) warmActivity(ctx context.Context) {
	if !s.cfg.MultiRepo || ctx.Err() != nil {
		return
	}
	t0 := time.Now()

	s.activityMu.Lock()
	s.activityPasses++
	reconcile := s.activityPasses%activityReconcileEvery == 0
	s.activityMu.Unlock()

	repos := s.repoList()
	updates := make([]activityProbeResult, len(repos))
	probedMask := make([]bool, len(repos))
	probed := 0

	g := new(errgroup.Group)
	g.SetLimit(activityWarmConcurrency)
	for i, rs := range repos {
		if ctx.Err() != nil {
			break
		}
		name := rs.name
		changes, hasWatcher := s.watcherChanges(name)
		_, cached := s.cachedActivity(name)
		if !shouldProbeActivity(cached, s.seenActivityChanges(name), changes, hasWatcher, reconcile) {
			continue
		}
		probed++
		g.Go(func() error {
			if ctx.Err() != nil {
				return nil
			}
			probeChanges, probeHasWatcher := s.watcherChanges(name)
			info := s.runRepoProbe(rs, repos)
			updates[i] = activityProbeResult{
				name:       name,
				info:       info,
				changes:    probeChanges,
				hasWatcher: probeHasWatcher,
			}
			probedMask[i] = true
			return nil
		})
	}
	_ = g.Wait()
	if ctx.Err() != nil {
		return
	}

	var toMerge []activityProbeResult
	for i, ok := range probedMask {
		if ok {
			toMerge = append(toMerge, updates[i])
		}
	}
	total := s.mergeActivity(toMerge...)

	s.logger.Info("server: repo activity cache warmed", "repos", total, "probed", probed, "took", time.Since(t0))
}

// watcherChanges returns a repository's watcher change count and whether it has
// a watcher at all. A repository without one is always probed, since nothing
// else can say whether its activity moved.
func (s *Server) watcherChanges(name string) (uint64, bool) {
	s.watchersMu.Lock()
	defer s.watchersMu.Unlock()
	w, ok := s.watchers[name]
	if !ok {
		return 0, false
	}
	return w.Changes(), true
}

// cachedActivity returns a repository's cached RepoInfo and whether one is
// cached. The map is copy-on-write, so the reference is read under the lock and
// the value returned is a copy.
func (s *Server) cachedActivity(name string) (model.RepoInfo, bool) {
	s.activityMu.RLock()
	defer s.activityMu.RUnlock()
	info, ok := s.activity[name]
	return info, ok
}

// seenActivityChanges returns the watcher change count recorded at the last
// recompute for a repository, or zero when none has been recorded.
func (s *Server) seenActivityChanges(name string) uint64 {
	s.activityMu.RLock()
	defer s.activityMu.RUnlock()
	return s.activityChanges[name]
}
