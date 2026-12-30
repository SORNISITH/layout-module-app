// Demo of layout-module-app: go run ./example, then open http://127.0.0.1:8160
package main

import (
	_ "embed"
	"html/template"
	"log"
	"net/http"
	"os"
	"path/filepath"

	layoutmoduleapp "github.com/SORNISITH/layout-module-app"
	layoutui "github.com/SORNISITH/layout-ui"
	themeui "github.com/SORNISITH/theme-ui"
	"github.com/gin-gonic/gin"
)

//go:embed index.html
var pageText string

var page = template.Must(template.New("page").Parse(pageText))

// check [Private]: stops the demo on a setup error.
func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	dir, err := os.MkdirTemp("", "layout-module-app-*")
	check(err)
	defer os.RemoveAll(dir)

	r := gin.New()
	layout := layoutui.New(layoutui.Config{
		Router: r,
		File:   filepath.Join(dir, "layout.config"),
		Parts: map[string][]layoutui.Part{
			"/demo": {
				{Part: "navigation", Side: "left", Width: 2},
				{Part: layoutui.Content},
				{Part: "footer"},
				{Part: "nav-links", In: "navigation"},
				{Part: "nav-logo", In: "navigation", Push: true},
				{Part: "popular", In: layoutui.Content, Width: 6},
				{Part: "new", In: layoutui.Content, Width: 6},
			},
		},
	})
	check(themeui.New(themeui.Config{Router: r, CSS: layout.ThemeCSS, Pick: func(c *gin.Context) themeui.Theme {
		name, _ := c.Cookie("theme")
		theme, _ := themeui.Find(name)
		return theme
	}}).Init())
	check(layout.Init())
	check(layoutmoduleapp.New(layoutmoduleapp.Config{Router: r, Layout: layout, Dev: true}).Init())

	r.GET("/demo", func(c *gin.Context) {
		c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo page</title>
<style>
body{margin:0;font:16px/1.5 var(--nz-font,system-ui,sans-serif);background:var(--nz-bg,#f2f2f2);color:var(--nz-text,#222)}
header,main,footer{padding:1rem;background:var(--nz-panel,#fff);border:var(--nz-border,1px solid #ccc)}
header{display:flex;gap:1rem;align-items:center}header a{color:var(--nz-primary,#1f5fa8);text-decoration:none;font-weight:600}
section{padding:1rem;border:var(--nz-border,1px solid var(--nz-line,#ccc));border-radius:var(--nz-round,0);background:var(--nz-bg,#f2f2f2)}
footer{color:var(--nz-muted,#636363)}
</style></head>
<body>
<header part="navigation"><a part="nav-logo" href="/demo">Tea Demo</a><nav part="nav-links"><a href="/demo">Home</a> <a href="/demo">About</a></nav></header>
<main>
<section part="popular"><h2>Popular</h2><p>Green tea from Kampot.</p></section>
<section part="new"><h2>New</h2><p>Iced jasmine tea.</p></section>
</main>
<footer part="footer">Demo page of layout-module-app.</footer>
</body></html>`))
	})

	r.GET("/", func(c *gin.Context) {
		if name, set := c.GetQuery("theme"); set {
			if theme, ok := themeui.Find(name); ok {
				c.SetCookie("theme", theme.Name, 0, "/", "", false, true)
			} else {
				c.SetCookie("theme", "", -1, "/", "", false, true)
			}
			c.Redirect(http.StatusSeeOther, "/")
			return
		}
		name, _ := c.Cookie("theme")
		theme, _ := themeui.Find(name)
		c.Header("Content-Type", "text/html; charset=utf-8")
		if err := page.Execute(c.Writer, gin.H{"Themes": themeui.Themes, "Theme": theme}); err != nil {
			log.Print(err)
		}
	})

	check(r.Run("127.0.0.1:8160"))
}
