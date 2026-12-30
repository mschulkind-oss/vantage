// Package config holds the unified runtime configuration for Vantage.
//
// A single [Config] models both run modes. Single-repo (serve) mode is built
// with [Defaults] then [Config.ApplyEnv] then explicit flag overrides
// (flag > env > default). Daemon mode is built with [Defaults] then
// [LoadDaemonFile] (TOML) then flag overrides, with [Config.MultiRepo] set.
//
// The frontend is the contract authority: this package does not re-derive any
// wire shapes, it only resolves the inputs that drive the services. Two
// semantics are load-bearing and mirrored from the historical behavior:
//
//   - exclude_dirs: absent from a source ⇒ [DefaultExcludeDirs]; present (even
//     when empty) ⇒ replace the defaults wholesale.
//   - walk_timeout: a bare TOML number is interpreted as seconds and stored as
//     a [time.Duration].
package config

import (
	_ "embed"
	"errors"
	"fmt"
	"math"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/BurntSushi/toml"
	"github.com/caarlos0/env/v11"

	"github.com/mschulkind-oss/vantage/internal/fsname"
)

// ExampleConfig is the annotated daemon-config template written by
// `vantage init-config`. It is embedded so the binary is self-contained.
//
//go:embed example.toml
var ExampleConfig string

// DefaultExcludeDirs lists directories hidden from file listings and
// recent-files by default: version-control metadata, dependency trees, language
// caches, and common build outputs. A config source may replace this set but an
// absent value leaves it intact (see the package doc).
var DefaultExcludeDirs = []string{
	// Version control & worktrees
	".git", ".hg", ".svn", "worktrees", ".worktrees",
	// Dependencies
	"node_modules", ".venv", "venv",
	// Language caches
	"__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".egg-info", ".tox", ".nox",
	// Build outputs
	"dist", "build", "target",
	// General caches
	".cache",
}

// DefaultWatcherIgnoreDefaults lists gitignore-style patterns that only the
// live-reload watcher applies before user and workspace ignore files. They keep
// generated dependency trees from consuming inotify watches. A daemon config may
// replace this set; an explicit empty list disables these watcher-only defaults.
var DefaultWatcherIgnoreDefaults = []string{
	".yolo/",
	".pi/",
	"node_modules/",
	".venv/",
	"venv/",
	"target/",
	"build/",
	"dist/",
	".cache/",
	"__pycache__/",
	".pytest_cache/",
	".mypy_cache/",
	".ruff_cache/",
	".tox/",
	".nox/",
	"worktrees/",
	".worktrees/",
}

// defaultHost is the loopback address bound when no host is configured.
const defaultHost = "127.0.0.1"

// defaultPort is the TCP port bound when no port is configured.
const defaultPort = 8000

// defaultWalkTimeout bounds the untracked-file discovery subprocess.
const defaultWalkTimeout = 30 * time.Second

// RepoConfig describes one repository served in daemon mode.
type RepoConfig struct {
	// Name is the repo's identifier; it appears in URLs and as the sidebar
	// label, and must be unique across the configuration.
	Name string `toml:"name"`
	// Path is the absolute, symlink-resolved repository root.
	Path string `toml:"path"`
	// AllowedReadRoots are additional absolute roots outside Path that the
	// filesystem service may read (e.g. shared skill directories).
	AllowedReadRoots []string `toml:"allowed_read_roots"`
	// Discovered marks a repo that a source-dir scan added, as opposed to an
	// explicit [[repos]] entry. It is deliberately not a TOML key — a config
	// file cannot set it — and exists so the daemon can retire an entry it
	// invented when the directory behind it goes away, which it must never do
	// to a repository someone wrote down by hand.
	Discovered bool `toml:"-"`
	// Loose marks the project that holds the Markdown beside a directory of
	// clones — the directory itself, served next to one project per clone
	// (docs/reference/serve-clones-directory.md §4). Its walks, git service and
	// watcher stop at every repository below it, and the viewer lists it
	// first. Like Discovered it is not a TOML key: only `serve` sets it.
	Loose bool `toml:"-"`
}

// Config is the resolved configuration shared by both run modes.
//
// Single-repo mode populates TargetRepo and leaves Repos empty. Daemon mode
// sets MultiRepo, fills Repos (explicitly and via SourceDirs discovery), and
// ignores TargetRepo.
type Config struct {
	// MultiRepo is true in daemon mode. It is the authoritative mode switch.
	MultiRepo bool

	// TargetRepo is the single-repo root (serve mode). Absolute and
	// symlink-resolved once [Config.Resolve] has run.
	TargetRepo string

	// ConfigPath is the daemon config file this Config was loaded from, or ""
	// when none was (serve mode, or a Config built in process). Absolute and
	// symlink-resolved once [Config.Resolve] has run, exactly like TargetRepo,
	// because it is an identity rather than merely a location: callers key
	// per-daemon state on it, and two spellings of one file must not read as two
	// daemons. The working directory is not usable for that — a daemon under
	// `systemctl --user` runs in "/" — see [starred.RootKey].
	//
	// It is not a setting any source can provide: [LoadDaemonFile] records where
	// it read from.
	ConfigPath string

	// Repos are the repositories served in daemon mode.
	Repos []RepoConfig
	// SourceDirs are parent directories scanned for additional git repos.
	SourceDirs []string

	// Host is the set of bind addresses. Always normalized to a slice; a
	// single TOML string or HOST env value becomes a one-element slice.
	Host []string
	// Port is the TCP listen port. PortExplicit reports whether Port came
	// from an explicit setting — a flag, an environment variable, or a
	// config file — rather than the built-in default. An explicit port is
	// a promise: the server binds exactly that port or fails to start and
	// never falls forward to another; only the default may fall forward.
	Port         int
	PortExplicit bool

	// Listen, when non-empty, replaces Host and Port: each entry is a whole
	// address with a port of its own, so one run can answer on
	// localhost:8001 and a tailnet name on :8000 at once. Every entry is
	// explicit — bound exactly, never walked forward — and all of them are
	// bound or none is.
	Listen []ListenAddr

	// AllowedOrigins are extra hostnames permitted to open the live-reload
	// WebSocket, beyond the always-allowed loopback names. Required when the
	// browser reaches Vantage under a non-localhost name (e.g. a machine's DNS
	// name over a tunnel); the browser's Origin hostname must appear here or the
	// handshake is rejected. Bare hostnames — no scheme or port.
	AllowedOrigins []string

	// ExcludeDirs are directory names hidden from listings and recents.
	ExcludeDirs []string
	// ExcludeDirsSet records whether a source explicitly provided ExcludeDirs.
	// It distinguishes "absent ⇒ defaults" from "present empty ⇒ replace".
	ExcludeDirsSet bool

	// ShowHidden controls whether dot-files appear in the sidebar.
	ShowHidden bool
	// WalkMaxDepth caps untracked-file discovery depth; nil means unlimited.
	WalkMaxDepth *int
	// WalkTimeout bounds the untracked-file discovery subprocess. A TOML
	// number is read as seconds.
	WalkTimeout time.Duration
	// UseIgnoreFiles toggles honoring ~/.config/vantage/ignore and
	// <repo>/.vantageignore. When false vantage acts as if neither existed.
	UseIgnoreFiles bool
	// WatcherIgnoreDefaults are watcher-only gitignore-style patterns applied
	// before user and workspace ignore files. Nil is normalized to an empty slice.
	WatcherIgnoreDefaults []string
	// WatcherIgnoreDefaultsSet records whether a source explicitly provided
	// WatcherIgnoreDefaults, distinguishing absent defaults from present empty.
	WatcherIgnoreDefaultsSet bool
	// LogLevel is the slog handler level name (DEBUG/INFO/WARNING/ERROR).
	LogLevel string
}

// Defaults returns a Config seeded with the built-in defaults: loopback host,
// port 8000, the default exclude set, hidden files shown, a 30s walk timeout,
// ignore files enabled, and an INFO log level. The single-repo target defaults
// to the current directory.
func Defaults() *Config {
	excl := make([]string, len(DefaultExcludeDirs))
	copy(excl, DefaultExcludeDirs)
	watcherDefaults := make([]string, len(DefaultWatcherIgnoreDefaults))
	copy(watcherDefaults, DefaultWatcherIgnoreDefaults)
	return &Config{
		TargetRepo:               ".",
		Host:                     []string{defaultHost},
		Port:                     defaultPort,
		ExcludeDirs:              excl,
		ExcludeDirsSet:           false,
		ShowHidden:               true,
		WalkMaxDepth:             nil,
		WalkTimeout:              defaultWalkTimeout,
		UseIgnoreFiles:           true,
		WatcherIgnoreDefaults:    watcherDefaults,
		WatcherIgnoreDefaultsSet: false,
		LogLevel:                 "INFO",
	}
}

// envInputs mirrors the environment surface honored in single-repo mode. Only
// keys that are actually present override the corresponding Config field;
// EXCLUDE_DIRS and WALK_TIMEOUT are handled separately so their presence can be
// tracked and their units interpreted.
type envInputs struct {
	TargetRepo     *string `env:"TARGET_REPO"`
	Host           *string `env:"HOST"`
	Listen         *string `env:"LISTEN"`
	AllowedOrigins *string `env:"ALLOWED_ORIGINS"`
	Port           *int    `env:"PORT"`
	ShowHidden     *bool   `env:"SHOW_HIDDEN"`
	WalkMaxDepth   *int    `env:"WALK_MAX_DEPTH"`
	UseIgnoreFiles *bool   `env:"USE_IGNORE_FILES"`
	LogLevel       *string `env:"VANTAGE_LOG_LEVEL"`
}

// ApplyEnv overlays environment variables onto c, modeling the env tier of the
// single-repo precedence chain (flag > env > default). Only present variables
// take effect, so unset variables preserve the seeded defaults. EXCLUDE_DIRS
// follows the absent-vs-present replacement rule; WALK_TIMEOUT is read as
// seconds. Returns an error only for malformed numeric or boolean values.
func (c *Config) ApplyEnv() error {
	var in envInputs
	if err := env.Parse(&in); err != nil {
		return fmt.Errorf("config: parsing environment: %w", err)
	}
	if in.TargetRepo != nil {
		c.TargetRepo = *in.TargetRepo
	}
	if in.Host != nil {
		c.Host = normalizeHosts(*in.Host)
		if len(c.Host) == 0 {
			return fmt.Errorf("config: HOST must not be empty")
		}
	}
	if in.AllowedOrigins != nil {
		c.AllowedOrigins = normalizeHosts(*in.AllowedOrigins)
	}
	if in.Port != nil {
		if *in.Port < 1 || *in.Port > 65535 {
			return fmt.Errorf("config: PORT must be between 1 and 65535, got %d", *in.Port)
		}
		c.Port = *in.Port
		c.PortExplicit = true
	}
	if in.Listen != nil {
		if in.Host != nil || in.Port != nil {
			return fmt.Errorf("config: LISTEN names whole addresses; it cannot be combined with HOST or PORT")
		}
		addrs, err := ParseListen(normalizeHosts(*in.Listen))
		if err != nil {
			return fmt.Errorf("config: LISTEN: %w", err)
		}
		c.Listen = addrs
	}
	if in.ShowHidden != nil {
		c.ShowHidden = *in.ShowHidden
	}
	if in.WalkMaxDepth != nil {
		c.WalkMaxDepth = in.WalkMaxDepth
	}
	if in.UseIgnoreFiles != nil {
		c.UseIgnoreFiles = *in.UseIgnoreFiles
	}
	if in.LogLevel != nil {
		c.LogLevel = *in.LogLevel
	}

	if raw, ok := os.LookupEnv("EXCLUDE_DIRS"); ok {
		// Present (even empty) replaces the defaults. Empty/whitespace entries
		// are dropped, so EXCLUDE_DIRS="" means "exclude nothing".
		c.SetExcludeDirs(dropEmpty(splitList(raw)))
	}
	if raw, ok := os.LookupEnv("WALK_TIMEOUT"); ok {
		d, err := parseSeconds(raw)
		if err != nil {
			return fmt.Errorf("config: WALK_TIMEOUT: %w", err)
		}
		c.WalkTimeout = d
	}
	return nil
}

// SetExcludeDirs replaces the exclude set and marks it as explicitly provided,
// so a later "absent" source does not reinstate the defaults. Passing an empty
// (non-nil) slice is a valid request to exclude nothing.
func (c *Config) SetExcludeDirs(dirs []string) {
	if dirs == nil {
		dirs = []string{}
	}
	c.ExcludeDirs = make([]string, len(dirs))
	copy(c.ExcludeDirs, dirs)
	c.ExcludeDirsSet = true
}

// SetWatcherIgnoreDefaults replaces the watcher-only default ignore patterns
// and marks them as explicitly provided. Passing an empty (non-nil) slice is a
// valid request to disable watcher-only defaults.
func (c *Config) SetWatcherIgnoreDefaults(patterns []string) {
	if patterns == nil {
		patterns = []string{}
	}
	c.WatcherIgnoreDefaults = make([]string, len(patterns))
	copy(c.WatcherIgnoreDefaults, patterns)
	c.WatcherIgnoreDefaultsSet = true
}

// daemonFile is the TOML schema for daemon mode. Pointer/optional fields let us
// distinguish an absent key from a zero value, which the exclude_dirs and
// walk-tuning semantics depend on.
type daemonFile struct {
	Repos                 []RepoConfig `toml:"repos"`
	SourceDirs            []string     `toml:"source_dirs"`
	Host                  hostField    `toml:"host"`
	Listen                hostField    `toml:"listen"`
	AllowedOrigins        hostField    `toml:"allowed_origins"`
	Port                  *int         `toml:"port"`
	ExcludeDirs           *[]string    `toml:"exclude_dirs"`
	ShowHidden            *bool        `toml:"show_hidden"`
	WalkMaxDepth          *int         `toml:"walk_max_depth"`
	WalkTimeout           *float64     `toml:"walk_timeout"`
	UseIgnore             *bool        `toml:"use_ignore_files"`
	WatcherIgnoreDefaults *[]string    `toml:"watcher_ignore_defaults"`
	LogLevel              *string      `toml:"log_level"`
}

// hostField accepts either a single string or an array of strings for a TOML
// host-list key (`host`, `allowed_origins`), always yielding a normalized
// slice.
type hostField struct {
	hosts []string
	set   bool
}

// UnmarshalTOML decodes the host key from either a scalar string or an array.
func (h *hostField) UnmarshalTOML(v any) error {
	switch val := v.(type) {
	case string:
		h.hosts = normalizeHosts(val)
	case []any:
		out := make([]string, 0, len(val))
		for _, item := range val {
			s, ok := item.(string)
			if !ok {
				return fmt.Errorf("config: host entries must be strings, got %T", item)
			}
			out = append(out, strings.TrimSpace(s))
		}
		h.hosts = dropEmpty(out)
	default:
		return fmt.Errorf("config: host must be a string or array of strings, got %T", v)
	}
	h.set = true
	return nil
}

// DaemonAddress reads only the address a client should probe for the daemon
// configured at path — see [Config.ProbeAddress] — with the daemon's defaults
// for whatever the file leaves out. Unlike [LoadDaemonFile] it resolves no path and scans no source dir,
// so it costs one small file read — what `serve` can afford before it knows
// whether a service is running at all.
func DaemonAddress(path string) (host string, port int, err error) {
	var df daemonFile
	if _, err := toml.DecodeFile(path, &df); err != nil {
		return "", 0, err
	}
	c := Defaults()
	if err := c.applyAddress(&df); err != nil {
		return "", 0, err
	}
	host, port = c.ProbeAddress()
	return host, port, nil
}

// applyAddress overlays the file's bind settings — host and port, or listen
// instead of both — onto c.
func (c *Config) applyAddress(df *daemonFile) error {
	if df.Listen.set {
		if df.Host.set || df.Port != nil {
			return fmt.Errorf("config: listen names whole addresses; remove host and port, or remove listen")
		}
		addrs, err := ParseListen(df.Listen.hosts)
		if err != nil {
			return fmt.Errorf("config: listen: %w", err)
		}
		c.Listen = addrs
		return nil
	}
	if df.Host.set {
		if len(df.Host.hosts) == 0 {
			return fmt.Errorf("config: host must not be empty")
		}
		c.Host = df.Host.hosts
	}
	if df.Port != nil {
		if *df.Port < 1 || *df.Port > 65535 {
			return fmt.Errorf("config: port must be between 1 and 65535, got %d", *df.Port)
		}
		c.Port = *df.Port
		c.PortExplicit = true
	}
	return nil
}

// ListenAddr is one address a run binds: a host (empty for every interface)
// and a port of its own.
type ListenAddr struct {
	Host string
	Port int
}

// String is the address as net.Listen takes it, an IPv6 host bracketed.
func (a ListenAddr) String() string {
	return net.JoinHostPort(a.Host, strconv.Itoa(a.Port))
}

// ParseListen reads "host:port" entries — "[::1]:8000" for an IPv6 host,
// ":8000" for every interface. A port must be named and between 1 and 65535,
// and no address may appear twice.
func ParseListen(entries []string) ([]ListenAddr, error) {
	if len(entries) == 0 {
		return nil, errors.New("at least one host:port address is required")
	}
	out := make([]ListenAddr, 0, len(entries))
	seen := make(map[ListenAddr]struct{}, len(entries))
	for _, e := range entries {
		host, portStr, err := net.SplitHostPort(strings.TrimSpace(e))
		if err != nil {
			return nil, fmt.Errorf("%q is not host:port (bracket an IPv6 host, as in [::1]:8000): %w", e, err)
		}
		port, err := strconv.Atoi(portStr)
		if err != nil || port < 1 || port > 65535 {
			return nil, fmt.Errorf("%q: the port must be a number from 1 to 65535", e)
		}
		a := ListenAddr{Host: host, Port: port}
		if _, dup := seen[a]; dup {
			return nil, fmt.Errorf("%q is listed twice", e)
		}
		seen[a] = struct{}{}
		out = append(out, a)
	}
	return out, nil
}

// ProbeAddress is the one address a client should try to reach this
// configuration at: the first listen entry, else the first host on Port.
func (c *Config) ProbeAddress() (host string, port int) {
	if len(c.Listen) > 0 {
		return c.Listen[0].Host, c.Listen[0].Port
	}
	host = defaultHost
	if len(c.Host) > 0 {
		host = c.Host[0]
	}
	return host, c.Port
}

// LoadDaemonFile reads a daemon TOML config from path, overlays it onto Config
// defaults, discovers repos from any source_dirs, and marks MultiRepo. It does
// not call Resolve or Validate; the caller applies flag overrides between this
// call and resolution.
func LoadDaemonFile(path string) (*Config, error) {
	expanded, err := expandUser(path)
	if err != nil {
		return nil, err
	}
	abs, err := filepath.Abs(expanded)
	if err != nil {
		return nil, fmt.Errorf("config: resolving config path %q: %w", path, err)
	}

	var df daemonFile
	if _, err := toml.DecodeFile(abs, &df); err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("config: config file not found: %s", abs)
		}
		return nil, fmt.Errorf("config: decoding %s: %w", abs, err)
	}

	c := Defaults()
	c.MultiRepo = true
	c.ConfigPath = abs
	c.Repos = df.Repos
	c.SourceDirs = df.SourceDirs

	if err := c.applyAddress(&df); err != nil {
		return nil, fmt.Errorf("decoding %s: %w", abs, err)
	}
	if df.AllowedOrigins.set {
		c.AllowedOrigins = df.AllowedOrigins.hosts
	}
	if df.ExcludeDirs != nil {
		c.SetExcludeDirs(*df.ExcludeDirs)
	}
	if df.ShowHidden != nil {
		c.ShowHidden = *df.ShowHidden
	}
	if df.WalkMaxDepth != nil {
		c.WalkMaxDepth = df.WalkMaxDepth
	}
	if df.WalkTimeout != nil {
		if math.IsNaN(*df.WalkTimeout) || math.IsInf(*df.WalkTimeout, 0) || *df.WalkTimeout <= 0 {
			return nil, fmt.Errorf("config: walk_timeout must be a positive number, got %v", *df.WalkTimeout)
		}
		c.WalkTimeout = secondsToDuration(*df.WalkTimeout)
	}
	if df.UseIgnore != nil {
		c.UseIgnoreFiles = *df.UseIgnore
	}
	if df.WatcherIgnoreDefaults != nil {
		c.SetWatcherIgnoreDefaults(*df.WatcherIgnoreDefaults)
	}
	if df.LogLevel != nil {
		c.LogLevel = *df.LogLevel
	}

	if err := c.Resolve(); err != nil {
		return nil, err
	}
	c.deriveRepoNames(runtime.GOOS)
	if len(c.SourceDirs) > 0 {
		c.DiscoverReposFromSourceDirs()
	}
	return c, nil
}

// deriveRepoNames gives every [[repos]] entry written without a name the base
// name of its resolved path, with a numeric "-N" suffix when that name is
// already taken. It is the name [Config.DiscoverReposFromSourceDirs] gives a
// repository it finds, and the name a reader who left the key out assumes.
//
// Leaving the name out must not leave it empty. The empty string is single-repo
// mode's sentinel, and the router refuses to route it (see resolveRepo in
// internal/server), so a project holding it lists as a blank row that no URL
// opens. A name written down always wins, wherever in the file it appears; only
// then is a derived one suffixed.
func (c *Config) deriveRepoNames(goos string) {
	taken := make(map[string]struct{}, len(c.Repos))
	for _, r := range c.Repos {
		if r.Name != "" {
			taken[fsname.Key(goos, r.Name)] = struct{}{}
		}
	}
	for i := range c.Repos {
		if c.Repos[i].Name != "" {
			continue
		}
		c.Repos[i].Name = uniqueRepoName(goos, filepath.Base(c.Repos[i].Path), taken)
	}
}

// uniqueRepoName returns base, or the first "base-N" (N counting from 2) whose
// [fsname.Key] is not in taken, and records the name it chose in taken.
func uniqueRepoName(goos, base string, taken map[string]struct{}) string {
	name := base
	for counter := 2; ; counter++ {
		if _, held := taken[fsname.Key(goos, name)]; !held {
			break
		}
		name = fmt.Sprintf("%s-%d", base, counter)
	}
	taken[fsname.Key(goos, name)] = struct{}{}
	return name
}

// Resolve makes all configured paths absolute and symlink-resolved. It is
// idempotent and safe to call after flag overrides. The single-repo TargetRepo
// is resolved too so serve mode and daemon mode share the same path discipline.
func (c *Config) Resolve() error {
	if c.TargetRepo != "" {
		p, err := resolvePath(c.TargetRepo)
		if err != nil {
			return err
		}
		c.TargetRepo = p
	}
	// The same discipline, for the same reason: ConfigPath is an *identity* —
	// `starred.RootKey` keys a daemon's bookmark file on it — and two spellings
	// of one file must not be two daemons. `LoadDaemonFile` only makes it
	// absolute, which leaves `~/.config/vantage/config.toml` and the path it
	// symlinks to reading as different daemons with different bookmark lists.
	if c.ConfigPath != "" {
		p, err := resolvePath(c.ConfigPath)
		if err != nil {
			return err
		}
		c.ConfigPath = p
	}
	for i := range c.Repos {
		p, err := resolvePath(c.Repos[i].Path)
		if err != nil {
			return err
		}
		c.Repos[i].Path = p
		for j := range c.Repos[i].AllowedReadRoots {
			r, err := resolvePath(c.Repos[i].AllowedReadRoots[j])
			if err != nil {
				return err
			}
			c.Repos[i].AllowedReadRoots[j] = r
		}
	}
	for i := range c.SourceDirs {
		p, err := resolvePath(c.SourceDirs[i])
		if err != nil {
			return err
		}
		c.SourceDirs[i] = p
	}
	return nil
}

// DiscoverReposFromSourceDirs scans each source dir for immediate subdirectories
// that contain a .git directory (skipping linked worktrees, which would
// duplicate projects and files when multiple trees exist) and appends any not
// already configured. Names default to the directory name, with a numeric "-N"
// suffix on collision. Added repos are marked Discovered, which is what makes
// them eligible for [Config.PruneMissingDiscoveredRepos] later. It returns the
// newly added repos.
//
// A collision is decided the way the platform's filesystem compares names
// ([fsname.Key]): on macOS "notes" collides with "Notes", because every
// project's review files are named after it in one shared directory, and there
// the two names would open the same files.
//
// Unreadable source dirs and entries are skipped silently; callers that want to
// warn can inspect the source-dir existence themselves.
func (c *Config) DiscoverReposFromSourceDirs() []RepoConfig {
	return c.discoverReposFromSourceDirs(runtime.GOOS)
}

// discoverReposFromSourceDirs is [Config.DiscoverReposFromSourceDirs] with the
// platform passed in, so a test on any host can reach every rule.
func (c *Config) discoverReposFromSourceDirs(goos string) []RepoConfig {
	existing := dirSet{}
	existingNames := make(map[string]struct{}, len(c.Repos))
	for _, r := range c.Repos {
		existing.add(r.Path)
		existingNames[fsname.Key(goos, r.Name)] = struct{}{}
	}

	var added []RepoConfig
	for _, dir := range c.SourceDirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		// os.ReadDir already returns entries sorted by name.
		for _, entry := range entries {
			name := entry.Name()
			if strings.HasPrefix(name, ".") {
				continue
			}
			full := filepath.Join(dir, name)
			if !isGitRepoDir(full) {
				continue
			}
			resolved, err := resolvePath(full)
			if err != nil {
				continue
			}
			if existing.holds(resolved) {
				continue
			}

			repo := RepoConfig{Name: uniqueRepoName(goos, name, existingNames), Path: resolved, Discovered: true}
			c.Repos = append(c.Repos, repo)
			existing.add(resolved)
			added = append(added, repo)
		}
	}
	return added
}

// dirSet is a set of directories that knows one however it is spelled.
//
// Resolving symlinks is not enough to make two spellings of a directory one
// string. On macOS the filesystem ignores case, and filepath.EvalSymlinks keeps
// the case it was given, so ~/Code and ~/code stay two strings for one
// directory. So a directory is also compared by what it is, with os.SameFile.
type dirSet struct {
	paths map[string]bool
	infos []os.FileInfo
}

// add puts the directory at path in the set.
func (d *dirSet) add(path string) {
	if d.paths == nil {
		d.paths = map[string]bool{}
	}
	d.paths[path] = true
	if info, err := os.Stat(path); err == nil {
		d.infos = append(d.infos, info)
	}
}

// holds reports whether the directory at path is in the set, spelled this way
// or any other.
func (d *dirSet) holds(path string) bool {
	if d.paths[path] {
		return true
	}
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	for _, other := range d.infos {
		if os.SameFile(info, other) {
			return true
		}
	}
	return false
}

// PruneMissingDiscoveredRepos removes every discovered repo whose directory is
// no longer one [Config.DiscoverReposFromSourceDirs] would add — gone, replaced
// by a file, or no longer holding a .git directory — and returns the removed
// entries. It is the inverse of that scan and the two are meant to run
// together: the pair reconciles the repo list with what the source dirs
// currently hold.
//
// Only Discovered repos are considered. An explicit [[repos]] entry whose path
// is missing stays in the list and keeps being served (as a repository whose
// every request fails), because the user asserted it should exist and a
// transiently-missing directory is not a retraction of that.
//
// A source dir that becomes unreadable in one go — an unmounted home, say —
// therefore looks exactly like every repo under it being deleted, and is
// treated that way. That is the honest reading: nothing under it can be served
// while it is gone, and the next scan restores every one of them when it is
// back.
func (c *Config) PruneMissingDiscoveredRepos() []RepoConfig {
	var removed []RepoConfig
	kept := c.Repos[:0]
	for _, r := range c.Repos {
		if r.Discovered && !isGitRepoDir(r.Path) {
			removed = append(removed, r)
			continue
		}
		kept = append(kept, r)
	}
	if len(removed) == 0 {
		return nil
	}
	c.Repos = kept
	return removed
}

// isGitRepoDir reports whether path is a directory holding a .git directory.
// Linked worktrees (where .git is a file) are excluded so multiple worktrees
// of the same repository do not duplicate projects.
func isGitRepoDir(path string) bool {
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return false
	}
	gitInfo, err := os.Stat(filepath.Join(path, ".git"))
	if err != nil || !gitInfo.IsDir() {
		return false
	}
	return true
}

// GetRepo returns the configured repo with the given name, or nil if none.
func (c *Config) GetRepo(name string) *RepoConfig {
	for i := range c.Repos {
		if c.Repos[i].Name == name {
			return &c.Repos[i]
		}
	}
	return nil
}

// Validate reports configuration errors for daemon mode. The five error classes
// are: no repositories configured, a repository name that is empty, duplicate
// repository names, a repository path that is missing or not a directory, and
// an allowed read root that is missing or not a directory. It returns one
// human-readable string per problem, in a stable order, or an empty slice when
// the config is sound.
func (c *Config) Validate() []string {
	return c.validate(runtime.GOOS)
}

func (c *Config) validate(goos string) []string {
	var errs []string

	if len(c.Repos) == 0 {
		errs = append(errs, "No repositories configured (add [[repos]] entries or source_dirs)")
	}

	seen := make(map[string]struct{}, len(c.Repos))
	for _, repo := range c.Repos {
		if repo.Name == "" {
			errs = append(errs, fmt.Sprintf("Repository name is empty: %s", repo.Path))
		} else if strings.ContainsAny(repo.Name, `/\`) || strings.Contains(repo.Name, "..") {
			errs = append(errs, fmt.Sprintf("Invalid repository name (must not contain /, \\, or ..): %s", repo.Name))
		}
		key := fsname.Key(goos, repo.Name)
		if _, dup := seen[key]; dup {
			errs = append(errs, fmt.Sprintf("Duplicate repository name: %s", repo.Name))
		}
		seen[key] = struct{}{}

		if info, err := os.Stat(repo.Path); err != nil {
			errs = append(errs, fmt.Sprintf("Repository path does not exist: %s", repo.Path))
		} else if !info.IsDir() {
			errs = append(errs, fmt.Sprintf("Repository path is not a directory: %s", repo.Path))
		}

		for _, root := range repo.AllowedReadRoots {
			if info, err := os.Stat(root); err != nil {
				errs = append(errs, fmt.Sprintf("Allowed read root does not exist for repo '%s': %s", repo.Name, root))
			} else if !info.IsDir() {
				errs = append(errs, fmt.Sprintf("Allowed read root is not a directory for repo '%s': %s", repo.Name, root))
			}
		}
	}

	return errs
}

// DefaultConfigPath returns the daemon config location, the "config.toml"
// resolved by [UserFilePath].
func DefaultConfigPath() (string, error) {
	return UserFilePath("config.toml")
}

// UserFilePath resolves one user-level vantage file — "config.toml", "ignore" —
// to an absolute path.
//
// The preferred directory is XDG-derived on every platform:
// $XDG_CONFIG_HOME/vantage, else ~/.config/vantage. It deliberately does not
// use [os.UserConfigDir], which hard-codes ~/Library/Application Support on
// darwin and consults XDG_CONFIG_HOME only on Linux — so a Mac silently got a
// second location that no doc, no help text and no other vantage path had ever
// named.
//
// Macs set up before 2026-09-04 hold their files under that Application
// Support directory, and they keep working: when the preferred path holds no
// such file and the legacy one does, the legacy one is returned. Moving the
// file to ~/.config/vantage is the whole migration.
func UserFilePath(name string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("config: locating home dir: %w", err)
	}
	return resolveUserFilePath(runtime.GOOS, home, os.Getenv("XDG_CONFIG_HOME"), name, fileExists), nil
}

// resolveUserFilePath is [UserFilePath] with the platform, the home directory,
// the XDG override and the existence check all passed in, so every branch —
// including darwin's — is reachable from a test on any host.
func resolveUserFilePath(goos, home, xdgConfigHome, name string, exists func(string) bool) string {
	preferred := filepath.Join(preferredConfigDir(home, xdgConfigHome), "vantage", name)
	if exists(preferred) {
		return preferred
	}
	if legacy := legacyConfigDir(goos, home); legacy != "" {
		if p := filepath.Join(legacy, "vantage", name); exists(p) {
			return p
		}
	}
	return preferred
}

// preferredConfigDir returns the base directory vantage's user files should
// live in. A relative XDG_CONFIG_HOME is not a usable base, so it is ignored
// rather than propagated as an error — the same call [os.UserConfigDir] makes,
// minus the error return.
func preferredConfigDir(home, xdgConfigHome string) string {
	if filepath.IsAbs(xdgConfigHome) {
		return xdgConfigHome
	}
	return filepath.Join(home, ".config")
}

// legacyConfigDir returns the base directory goos used before 2026-09-04, or
// "" when that platform never had one that differed from [preferredConfigDir].
// Only darwin ever did: [os.UserConfigDir] answers ~/Library/Application
// Support there, while on Linux it already answers the XDG path.
func legacyConfigDir(goos, home string) string {
	if goos != "darwin" {
		return ""
	}
	return filepath.Join(home, "Library", "Application Support")
}

// fileExists reports whether p can be stat'd, the existence check
// [UserFilePath] resolves its fallback with.
func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// UserStarred is the reader's own `[starred]` table, from their user config.
type UserStarred struct {
	// Promote is a list of repo-relative paths and gitignore-syntax patterns,
	// applied in every repository they open.
	Promote []string `toml:"promote"`
}

// userStarredFile is the narrow view of the user config this reader decodes. It
// names one table and ignores the rest of the file, which is the whole point.
type userStarredFile struct {
	Starred UserStarred `toml:"starred"`
}

// LoadUserStarred reads only the `[starred]` table from the user's config file.
//
// A missing file is not an error — most readers have none — so it yields the zero
// value and nil.
//
// Narrow on purpose, in two ways that are both load-bearing:
//
// It does not route through [LoadDaemonFile]. That function sets MultiRepo
// unconditionally and overlays hosts, ports and repository lists, so calling it
// from serve mode would flip a single-repo process into daemon mode as a
// side-effect of reading one list.
//
// And it does not police unknown keys, where [repoconfig.Parse] warns about one
// in the tables it owns. This file is the daemon's own config, full of keys that
// are none of this reader's business; policing them here would reject, or warn
// about, every real daemon config in existence.
func LoadUserStarred() (UserStarred, error) {
	path, err := UserFilePath("config.toml")
	if err != nil {
		return UserStarred{}, err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return UserStarred{}, nil
	}
	if err != nil {
		return UserStarred{}, fmt.Errorf("config: reading %s: %w", path, err)
	}

	var f userStarredFile
	if _, err := toml.Decode(string(data), &f); err != nil {
		return UserStarred{}, fmt.Errorf("config: decoding %s: %w", path, err)
	}
	return f.Starred, nil
}

// userThemeFile is the narrow view of the user config [LoadUserTheme] decodes.
type userThemeFile struct {
	Theme string `toml:"theme"`
}

// LoadUserTheme reads only the top-level `theme` key from the user's config
// file: the color theme a browser shows until its reader picks another in the
// settings menu. "" — no file, or no key — means the built-in look.
//
// Narrow for the same reasons as [LoadUserStarred], and read from the same
// file in both modes: a color theme is the reader's setting, not a
// repository's, so serve mode honors it too.
func LoadUserTheme() (string, error) {
	path, err := UserFilePath("config.toml")
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("config: reading %s: %w", path, err)
	}

	var f userThemeFile
	if _, err := toml.Decode(string(data), &f); err != nil {
		return "", fmt.Errorf("config: decoding %s: %w", path, err)
	}
	return f.Theme, nil
}

// userTipsFile is the narrow view of the user config [LoadUserTips] decodes.
type userTipsFile struct {
	Tips *bool `toml:"tips"`
}

// LoadUserTips reads only the top-level `tips` key from the user's config file:
// whether `serve` may print its one-line startup tip about the background
// service. Absent — no file, or no key — means yes; `tips = false` turns it
// off, as the VANTAGE_NO_TIPS environment variable does.
//
// Narrow for the same reasons as [LoadUserStarred]: serve mode reads it, and
// must not be turned into daemon mode by reading one key.
func LoadUserTips() (bool, error) {
	path, err := UserFilePath("config.toml")
	if err != nil {
		return true, err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return true, nil
	}
	if err != nil {
		return true, fmt.Errorf("config: reading %s: %w", path, err)
	}

	var f userTipsFile
	if _, err := toml.Decode(string(data), &f); err != nil {
		return true, fmt.Errorf("config: decoding %s: %w", path, err)
	}
	if f.Tips == nil {
		return true, nil
	}
	return *f.Tips, nil
}

// UserThemesDir returns the directory user color themes are read from: a
// "themes" folder beside the config.toml [UserFilePath] resolves.
//
// It is derived from the config file rather than resolved as a name of its
// own, because [UserFilePath] decides the legacy fallback per name. On a Mac
// whose config still lives under ~/Library/Application Support, a themes folder
// created there — "beside your config", as the guide says — would otherwise
// lose to the ~/.config path chosen at startup while it did not yet exist, and
// never be read.
func UserThemesDir() (string, error) {
	path, err := UserFilePath("config.toml")
	if err != nil {
		return "", err
	}
	return filepath.Join(filepath.Dir(path), "themes"), nil
}

// DataFilePath resolves one user-level vantage *data* file or directory —
// "reviews", "starred/<file>.json" — under the literal ~/.local/share/vantage.
// `name` is relative and may carry separators.
//
// Deliberately NOT XDG-resolved, and with no darwin legacy fallback, which is
// what separates this from [UserFilePath]. Everything under here is content the
// user made rather than a setting they wrote, so it is an on-disk upgrade
// contract: the path must stay byte-stable across releases regardless of
// XDG_DATA_HOME, because a release that moved it would silently orphan what is
// already there rather than fail.
//
// It is also the line between the two kinds of state. A setting belongs beside
// the config, where a user edits it and a dotfile manager may sync it; durable
// content does not — a bookmark list keyed by absolute paths on one machine is
// noise on another.
func DataFilePath(name string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("config: locating home dir: %w", err)
	}
	return filepath.Join(home, ".local", "share", "vantage", name), nil
}

// ReviewDir returns the on-disk review store, the literal
// ~/.local/share/vantage/reviews. See [DataFilePath], which owns that prefix so
// only one copy of it exists in this package.
func ReviewDir() (string, error) {
	return DataFilePath("reviews")
}

// normalizeHosts splits a host string on commas, trims whitespace, and drops
// empties — yielding the canonical []string form used everywhere downstream.
func normalizeHosts(s string) []string {
	return dropEmpty(splitList(s))
}

// splitList splits a comma-separated value and trims each element. Empty
// elements are preserved for callers (like EXCLUDE_DIRS) that filter later via
// dropEmpty themselves; normalizeHosts drops them.
func splitList(s string) []string {
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		out = append(out, strings.TrimSpace(p))
	}
	return out
}

// dropEmpty returns ss without empty strings, preserving order.
func dropEmpty(ss []string) []string {
	out := make([]string, 0, len(ss))
	for _, s := range ss {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

// parseSeconds reads a numeric seconds value (the legacy float convention) into
// a Duration.
func parseSeconds(raw string) (time.Duration, error) {
	secs, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
	if err != nil || math.IsNaN(secs) || math.IsInf(secs, 0) || secs <= 0 {
		return 0, fmt.Errorf("expected a positive number of seconds, got %q", raw)
	}
	return secondsToDuration(secs), nil
}

// secondsToDuration converts a float number of seconds to a Duration without
// losing sub-second precision.
func secondsToDuration(secs float64) time.Duration {
	return time.Duration(secs * float64(time.Second))
}

// expandUser expands a leading ~ to the user's home directory.
func expandUser(p string) (string, error) {
	if p == "~" || strings.HasPrefix(p, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("config: expanding %q: %w", p, err)
		}
		if p == "~" {
			return home, nil
		}
		return filepath.Join(home, p[2:]), nil
	}
	return p, nil
}

// resolvePath expands ~, makes the path absolute, and resolves symlinks. When
// the path does not exist yet, symlink resolution is skipped and the absolute
// form is returned so validation can report a precise missing-path error.
func resolvePath(p string) (string, error) {
	expanded, err := expandUser(p)
	if err != nil {
		return "", err
	}
	abs, err := filepath.Abs(expanded)
	if err != nil {
		return "", fmt.Errorf("config: resolving path %q: %w", p, err)
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		return resolved, nil
	}
	return abs, nil
}

// sortedExcludeDirs returns a copy of the exclude set in sorted order. It exists
// for deterministic comparisons and logging; the live set order is irrelevant.
func sortedExcludeDirs(dirs []string) []string {
	out := make([]string, len(dirs))
	copy(out, dirs)
	sort.Strings(out)
	return out
}
