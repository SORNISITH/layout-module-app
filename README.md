# layout-module-app: Drag and drop layout editor for Go

Opens on `/layout-dev` while you build your app. It finds the pages of all UI modules in the app; you place them on a grid with the mouse and choose a theme. Save writes `layout.config`, and the normal app shows it with `layout-ui`.

![layout-module-app](screenshot.png)

## Configuration

```go
// before Init of the UI modules
layout := layoutui.New(layoutui.Config{Router: router, File: "layout.config"}) // the online app needs only this
err := layout.Init()

err = layoutmoduleapp.New(layoutmoduleapp.Config{
	Router: router, Layout: layout, Dev: os.Getenv("LAYOUT_DEV") == "1",
}).Init()
```

```bash
LAYOUT_DEV=1 go run .     # open /layout-dev, save, then put layout.config in git
```

### Config

| Field | Type | Default |
| --- | --- | --- |
| `Router` | `gin.IRouter` | required, the main router |
| `Layout` | `*layoutui.Module` | required, with `File` |
| `Dev` | `bool` | `false`: no route at all |
| `Prefix` | `string` | `"/layout-dev"` |
| `UI` | `[]string` | none; more addresses for the list, like `/khqr/demo` |
| `Allow` | `func(c *gin.Context) bool` | only a browser on this computer |

## Use

| Do | How |
| --- | --- |
| Add a component | drag it from the list, or click it |
| Move | drag, or arrow keys; it snaps to the grid, cards below move down |
| Size | drag a corner or side, or `Shift` + arrow keys; "Fit to content" for the height |
| Put others beside a component | New page with the address of that component |
| Remove | `Delete` |
| Undo, redo, save | `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+S` |
| Zoom | `Ctrl` + mouse wheel |
| Theme | colors of `theme-ui`, own colors, gap and corners |
| Phone | the Phone button shows the cards one below the other, in the order of the grid |

## Custom

```go
layoutmoduleapp.Config{Prefix: "/design", UI: []string{"/khqr/demo"}}
layoutmoduleapp.Config{Allow: isAdmin} // other computers too, only for people you trust
```

`layout.config` is JSON, you can also write it by hand:

```json
{
  "theme": {"name": "nord"},
  "pages": {
    "/home": {"rowHeight": "12px", "items": [
      {"ui": "/profile", "col": 1, "row": 1, "width": 7, "rows": 30},
      {"ui": "/billing", "col": 8, "row": 1, "width": 5, "rows": 17}
    ]}
  }
}
```

## API

- `layoutmoduleapp.New(config Config) *Module`, `(m *Module) Init() error`
- `(m *Module) Components() []Component`: the pages found in the app

## Endpoints

| Method | Path | Returns |
| --- | --- | --- |
| `GET` | `/layout-dev` | the editor |
| `POST` | `/layout-dev` | `{"version": "..."}`; `409` if the file was changed by somebody else |

## Limits

- Never set `Dev` online: the editor writes a file on the server.
- Found alone: `GET` addresses without `:id`. Write others in "Other address" or in `Config.UI`.
- A card higher than its place scrolls inside.
- The theme is for the pages of the layout; for all other pages use `theme-ui`.
- After you change `layout.config` by hand, restart the app.
