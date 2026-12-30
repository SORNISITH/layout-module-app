# layout-module-app: Drag and drop layout editor for Go

**[Example](https://sornisith.github.io/example/layout-module-app)**

Opens on `/layout-dev` while you build your app. It shows the real page, and you move its parts with the mouse: navigation, blocks, footer, and pages of other modules. New pages from cards and the theme are on `/layout-dev/cards`. Save writes `layout.config`, and the normal app shows it with `layout-ui`.

![layout-module-app](screenshot.png)

## Configuration

```go
// before Init of the UI modules
layout := layoutui.New(layoutui.Config{Router: router, File: "layout.config"}) // the online app needs only this
err := layout.Init()

err = layoutmoduleapp.New(layoutmoduleapp.Config{
	Router: router, Layout: layout, Dev: true, // GIN_MODE=release: no editor
}).Init()
```

```bash
go run .     # open /layout-dev, save, then put layout.config in git
```

### Config

| Field | Type | Default |
| --- | --- | --- |
| `Router` | `gin.IRouter` | required, the main router |
| `Layout` | `*layoutui.Module` | required, with `File` |
| `Dev` | `bool` | `false`: no route at all; the same with `GIN_MODE=release` |
| `Prefix` | `string` | `"/layout-dev"` |
| `UI` | `[]string` | none; more addresses for the list, like `/khqr/demo` |
| `Allow` | `func(c *gin.Context) bool` | only a browser on this computer |

### Theme for all pages

```go
layout := layoutui.New(layoutui.Config{Router: router, File: "layout.config"})
err := themeui.New(themeui.Config{Router: router, CSS: layout.ThemeCSS}).Init()
err = layout.Init()
```

### Hot reload

| Change | What happens |
| --- | --- |
| Save in the editor | open pages of the layout reload |
| `layout.config` by hand | the pages and the editor reload; unsaved work in the editor stays |
| Code, with `air` or another watcher | they reload when the app is back |

## Move the parts of a page

| Do | How |
| --- | --- |
| Move | drag it; a line shows where it goes |
| Two beside each other | drop it on the left or right edge of a block |
| Navigation at the side | drag it to the left or right edge of the page |
| Menu that is already at the side | drag it to the other side, pull the handle for its width; only this page changes |
| Inside the navigation | double-click, then drag the logo, search, cart ... |
| Width | drag the blue handle, `Shift` + arrow keys, or write 1 to 12 |
| Width on a tablet or phone | press Tablet or Phone, then the same; without it blocks are full width |
| Height | write `20rem`: at least this high |
| Earlier, later | arrow keys |
| Hide, show | `Delete`, or the button |
| Page of another module | click it in "Add from other pages" |
| Only on this page | navigation and footer change on all pages, tick the box for one page |
| Undo, redo, save | `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+S` |

- Your module: `part="name"` on every block, see [layout-ui](https://github.com/SORNISITH/layout-ui).

## Cards and theme

| Do | How |
| --- | --- |
| Add a component | drag it from the list, or click it |
| Move | drag, or arrow keys; it snaps to the grid, cards below move down |
| Size | drag a corner or side, or `Shift` + arrow keys; "Fit to content" for the height |
| No scrolling in a card | "Grow with the content": cards below move down; off when you make the card lower |
| Address with a value | click `/card/:id`, write the value, Add |
| Put others beside a component | Add or edit a page, choose the address of that component; it keeps its size |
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
  "parts": {"*": [{"part": "navigation", "side": "left", "width": 2}, {"part": "content"}, {"part": "footer"}]},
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
| `GET` | `/layout-dev` | the editor on the real page |
| `GET` | `/layout-dev/cards` | the editor for cards and theme |
| `POST` | `/layout-dev/preview` | `{"css": "...", "cards": "..."}`; `400` with the mistake |
| `GET` | `/layout-dev/version` | text, changes with the file and with every start |
| `POST` | `/layout-dev` | `{"version": "...", "live": "..."}`; `409` if the file was changed by somebody else |

## Limits

- `Allow` for other people: they can write `layout.config`, only for people you trust.
