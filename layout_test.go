package layoutmoduleapp

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	layoutui "github.com/SORNISITH/layout-ui"
	"github.com/gin-gonic/gin"
)

func app(t *testing.T, config Config) (*Module, *gin.Engine, string) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r, file := gin.New(), filepath.Join(t.TempDir(), "layout.config")
	layout := layoutui.New(layoutui.Config{Router: r, File: file})
	if err := layout.Init(); err != nil {
		t.Fatal(err)
	}
	config.Router, config.Layout = r, layout
	m := New(config)
	if err := m.Init(); err != nil {
		t.Fatal(err)
	}
	page := func(c *gin.Context) { c.String(200, "ui") }
	r.GET("/billing", page)
	r.GET("/billing/:id", page)
	r.GET("/billing/page.css", page)
	r.GET("/api/pay", page)
	r.POST("/form", page)
	return m, r, file
}

func do(r *gin.Engine, method, body string, header ...string) *httptest.ResponseRecorder {
	return doAt(r, "", method, body, header...)
}

func doAt(r *gin.Engine, path, method, body string, header ...string) *httptest.ResponseRecorder {
	q := httptest.NewRequest(method, "http://127.0.0.1:7274/layout-dev"+path, strings.NewReader(body))
	q.RemoteAddr = "127.0.0.1:5000"
	for i := 0; i < len(header); i += 2 {
		if header[i] == "Host" {
			q.Host = header[i+1]
		} else if header[i] == "From" {
			q.RemoteAddr = header[i+1]
		} else {
			q.Header.Set(header[i], header[i+1])
		}
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, q)
	return w
}

func TestEditor(t *testing.T) {
	m, r, file := app(t, Config{Dev: true, UI: []string{"/khqr/demo"}})
	found := m.Components()
	if len(found) != 3 || found[0].Path != "/khqr/demo" || found[1].Path != "/billing" || found[2].Path != "/billing/:id" {
		t.Error(found)
	}
	if w := do(r, "GET", ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"path":"/billing"`) {
		t.Error(w.Code, w.Body.String())
	}
	if w := doAt(r, "/preview", "POST", `{"path":"/","parts":{"*":[{"part":"navigation","side":"left","width":2},{"part":"content"}]}}`); w.Code != 200 || !strings.Contains(w.Body.String(), "grid-column:1/3") {
		t.Error("preview: ", w.Code, w.Body)
	}
	if w := doAt(r, "/preview", "POST", `{"path":"/","parts":{"*":[{"part":"}"}]}}`); w.Code != 400 {
		t.Error("preview of a wrong part: ", w.Code)
	}
	if w := doAt(r, "/cards", "GET", ""); w.Code != 200 || !strings.Contains(w.Body.String(), "gruvbox-dark") {
		t.Error(w.Code, w.Body.String())
	}
	page := `{"pages":{"/home":{"rowHeight":"12px","items":[{"ui":"/billing","col":1,"row":1,"width":6,"rows":9}]}}}`
	if w := do(r, "POST", page); w.Code != 200 || !strings.Contains(w.Body.String(), `"version":"`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if content, err := os.ReadFile(file); err != nil || !strings.Contains(string(content), `"/home"`) {
		t.Error(string(content), err)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/home", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `data-ui="/billing"`) {
		t.Error("not shown: ", w.Code)
	}
	w = httptest.NewRecorder()
	q := httptest.NewRequest("GET", "http://127.0.0.1/layout-dev/version", nil)
	q.RemoteAddr = "127.0.0.1:5000"
	r.ServeHTTP(w, q)
	if w.Code != 200 || w.Body.String() != m.config.Layout.Version() {
		t.Error("version: ", w.Code, w.Body)
	}
	for body, code := range map[string]int{page: 409, `{"pagez":{}}`: 400, `no`: 400} {
		if w := do(r, "POST", body); w.Code != code {
			t.Errorf("%s = %d %s", body, w.Code, w.Body)
		}
	}
}

func TestOnlyTheDeveloper(t *testing.T) {
	_, r, _ := app(t, Config{Dev: true})
	for _, header := range [][]string{
		{"From", "192.168.1.5:5000"}, {"X-Forwarded-For", "1.2.3.4"}, {"Host", "evil.example.com"}, {"Origin", "https://evil.example.com"}, {"Sec-Fetch-Site", "cross-site"},
	} {
		if w := do(r, "POST", `{"pages":{}}`, header...); w.Code != 403 {
			t.Errorf("%v = %d", header, w.Code)
		}
	}
	if w := doAt(r, "/preview", "POST", `{}`, "From", "192.168.1.5:5000"); w.Code != 403 {
		t.Error("preview for others = ", w.Code)
	}
	if w := do(r, "GET", "", "Host", "localhost:7274"); w.Code != 200 {
		t.Error("localhost = ", w.Code)
	}
	_, r, _ = app(t, Config{})
	if w := do(r, "GET", ""); w.Code != 404 {
		t.Error("without Dev = ", w.Code)
	}
	gin.SetMode(gin.ReleaseMode)
	defer gin.SetMode(gin.TestMode)
	r = gin.New()
	if err := New(Config{Router: r, Layout: layoutui.New(layoutui.Config{}), Dev: true}).Init(); err != nil || len(r.Routes()) != 0 {
		t.Error("the editor is there in release mode: ", err)
	}
	gin.SetMode(gin.TestMode)
	if New(Config{Dev: true}).Init() == nil {
		t.Error("accepted no router")
	}
}

func TestModuleOf(t *testing.T) {
	for handler, want := range map[string]string{
		"github.com/x/pay-ui.(*Module).Mount.func1": "pay-ui true", "github.com/x/error-ui/engine.(*Handler).NotFound-fm": "error-ui true",
		"nz.com/share.newTry.func1": "share false", "main.main.func1": "main false",
	} {
		name, ui := moduleOf(handler)
		if got := name + map[bool]string{true: " true", false: " false"}[ui]; got != want {
			t.Error(handler, got)
		}
	}
}
