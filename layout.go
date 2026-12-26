// Package layoutmoduleapp:
//
//	layout := layoutui.New(layoutui.Config{Router: r, File: "layout.config"}) // the normal app needs only this
//	err := layout.Init()
//	err = layoutmoduleapp.New(layoutmoduleapp.Config{Router: r, Layout: layout, Dev: true}).Init()
//
// Routes: GET /layout-dev  GET /layout-dev/cards  POST /layout-dev  POST /layout-dev/preview  GET /layout-dev/version
// Custom: Config{Prefix: "/design", UI: []string{"/khqr/demo"}}
package layoutmoduleapp

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"html/template"
	"net"
	"net/http"
	"path"
	"sort"
	"strings"

	layoutui "github.com/SORNISITH/layout-ui"
	themeui "github.com/SORNISITH/theme-ui"
	"github.com/gin-gonic/gin"
)

//go:embed web/edit.html
var pageHTML string

//go:embed web/live.html
var liveHTML string

//go:embed web/live.js
var liveJS string

//go:embed web/edit.css
var pageCSS string

//go:embed web/edit.js
var pageJS string

var (
	pageTemplate = template.Must(template.New("edit").Parse(pageHTML))
	liveTemplate = template.Must(template.New("live").Parse(liveHTML))
)

// Config [Public]: settings.
type Config struct {
	Router gin.IRouter               // required, the main router (*gin.Engine)
	Layout *layoutui.Module          // required, with File
	Dev    bool                      // true; false (default) or GIN_MODE=release = no route at all
	Prefix string                    // "/layout-dev" (default)
	UI     []string                  // []string{"/khqr/demo"}, addresses that are not found alone
	Allow  func(c *gin.Context) bool // who can edit; this computer only (default)
}

// Component [Public]: one page of the app that can be a card.
type Component struct {
	Module string `json:"module"` // "pay-ui"
	Path   string `json:"path"`   // "/billing", "/card/:id"
	UI     bool   `json:"ui"`     // from a module with the name *-ui
}

// Module [Public]: the layout editor.
type Module struct {
	config Config
	routes func() gin.RoutesInfo
}

// New [Public]: creates the module.
func New(config Config) *Module {
	if config.Prefix == "" {
		config.Prefix = "/layout-dev"
	}
	if config.Allow == nil {
		config.Allow = local
	}
	return &Module{config: config}
}

// Init [Public]: mounts the editor if Dev is true and gin is not in release mode.
func (m *Module) Init() error {
	c := m.config
	if !c.Dev || gin.Mode() == gin.ReleaseMode {
		return nil
	}
	engine, ok := c.Router.(interface{ Routes() gin.RoutesInfo })
	if !ok || c.Layout == nil {
		return errors.New("layout-module-app: Router (the main router) and Layout are required")
	}
	m.routes = engine.Routes
	guard := func(g *gin.Context) {
		if !c.Allow(g) || http.NewCrossOriginProtection().Check(g.Request) != nil {
			g.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "the layout editor is only for the developer"})
		}
	}
	c.Router.GET(c.Prefix, guard, m.handleLive)
	c.Router.GET(c.Prefix+"/cards", guard, m.handlePage)
	c.Router.POST(c.Prefix+"/preview", guard, m.handlePreview)
	c.Router.POST(c.Prefix, guard, m.handleSave)
	c.Router.GET(c.Prefix+"/version", guard, m.handleVersion)
	c.Layout.Watch(c.Prefix + "/version")
	return nil
}

// local [Private]: allows a browser on this computer, not behind a proxy and not with the name of another site.
func local(c *gin.Context) bool {
	for _, name := range []string{"X-Forwarded-For", "X-Real-IP", "Forwarded", "CF-Connecting-IP"} {
		if c.GetHeader(name) != "" {
			return false
		}
	}
	loopback := func(address string) bool {
		host, _, err := net.SplitHostPort(address)
		if err != nil {
			host = strings.Trim(address, "[]")
		}
		ip := net.ParseIP(host)
		return host == "localhost" || ip != nil && ip.IsLoopback()
	}
	return loopback(c.Request.RemoteAddr) && loopback(c.Request.Host)
}

// Components [Public]: finds the pages of the app in its routes.
func (m *Module) Components() []Component {
	var found []Component
	for _, route := range m.routes() {
		module, ui := moduleOf(route.Handler)
		last := path.Base(route.Path)
		if route.Method != http.MethodGet || strings.Contains(route.Path, "*") || strings.Contains(last, ".") || last == ":file" || route.Path == m.config.Prefix || strings.HasPrefix(route.Path, m.config.Prefix+"/") ||
			module == "layout-ui" || !ui && strings.HasPrefix(route.Path, "/api/") {
			continue
		}
		found = append(found, Component{module, route.Path, ui})
	}
	for _, address := range m.config.UI {
		found = append(found, Component{"your list", address, true})
	}
	sort.Slice(found, func(i, j int) bool {
		a, b := found[i], found[j]
		if a.UI != b.UI {
			return a.UI
		}
		return a.Module+" "+a.Path < b.Module+" "+b.Path
	})
	return found
}

// moduleOf [Private]: "github.com/x/pay-ui.(*Module).Mount.func1" -> "pay-ui", true
func moduleOf(handler string) (name string, ui bool) {
	slash := strings.LastIndex(handler, "/")
	pkg, _, _ := strings.Cut(handler[slash+1:], ".")
	parts := strings.Split(handler[:slash+1]+pkg, "/")
	for _, part := range parts {
		if strings.HasSuffix(part, "-ui") {
			return part, true
		}
	}
	return parts[len(parts)-1], false
}

// handleLive [Route]: GET /layout-dev
func (m *Module) handleLive(c *gin.Context) {
	layout, err := m.config.Layout.Layout()
	if err != nil {
		c.String(http.StatusInternalServerError, "%v", err)
		return
	}
	show(c, liveTemplate, gin.H{"CSS": template.CSS(pageCSS), "JS": template.JS(liveJS), "Data": gin.H{
		"live": m.config.Layout.Version(), "layout": layout, "code": m.config.Layout.Parts(), "grids": m.config.Layout.Pages(), "components": m.Components(), "cardCSS": layoutui.CardCSS, "edit": layoutui.EditQuery,
	}})
}

// handlePreview [Route]: POST /layout-dev/preview
func (m *Module) handlePreview(c *gin.Context) {
	var in struct {
		Path  string                     `json:"path"`
		Parts map[string][]layoutui.Part `json:"parts"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)).Decode(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	css, cards, err := m.config.Layout.Preview(in.Path, in.Parts)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": strings.TrimPrefix(err.Error(), "layout-ui: ")})
		return
	}
	c.JSON(http.StatusOK, gin.H{"css": css, "cards": cards})
}

// show [Private]: sends one of the two editors.
func show(c *gin.Context, page *template.Template, data gin.H) {
	var out bytes.Buffer
	if err := page.Execute(&out, data); err != nil {
		c.String(http.StatusInternalServerError, "%v", err)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.Header("Content-Security-Policy", "frame-ancestors 'self'")
	c.Data(http.StatusOK, "text/html; charset=utf-8", out.Bytes())
}

// handlePage [Route]: GET /layout-dev/cards
func (m *Module) handlePage(c *gin.Context) {
	layout, err := m.config.Layout.Layout()
	if err != nil {
		c.String(http.StatusInternalServerError, "%v", err)
		return
	}
	type look struct {
		Name string `json:"name"`
		CSS  string `json:"css"`
	}
	looks := make([]look, len(themeui.Themes))
	for i, theme := range themeui.Themes {
		looks[i] = look{theme.Name, theme.RootCSS()}
	}
	show(c, pageTemplate, gin.H{"CSS": template.CSS(pageCSS), "JS": template.JS(pageJS), "Data": gin.H{
		"live": m.config.Layout.Version(), "layout": layout, "code": m.config.Layout.Pages(), "components": m.Components(), "themes": looks, "css": m.config.Layout.CSS(), "cardCSS": layoutui.CardCSS,
	}})
}

// handleSave [Route]: POST /layout-dev
func (m *Module) handleSave(c *gin.Context) {
	var layout layoutui.Layout
	decoder := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&layout); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	version, err := m.config.Layout.Save(layout)
	switch {
	case errors.Is(err, layoutui.ErrChanged):
		c.JSON(http.StatusConflict, gin.H{"error": "The file was changed by somebody else. Reload this page first."})
	case err != nil:
		c.JSON(http.StatusBadRequest, gin.H{"error": strings.TrimPrefix(err.Error(), "layout-ui: ")})
	default:
		c.JSON(http.StatusOK, gin.H{"version": version, "live": m.config.Layout.Version()})
	}
}

// handleVersion [Route]: GET /layout-dev/version
func (m *Module) handleVersion(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.String(http.StatusOK, "%s", m.config.Layout.Version())
}
