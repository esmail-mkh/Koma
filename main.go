package main

import (
	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()
	settings := app.GetSettings()

	winWidth := 1360
	winHeight := 860
	if settings.WindowWidth >= 640 && settings.WindowHeight >= 480 {
		winWidth = settings.WindowWidth
		winHeight = settings.WindowHeight
	}
	startState := options.Normal
	if settings.WindowMaximized {
		startState = options.Maximised
	}

	err := wails.Run(&options.App{
		Title:            "MangaReader",
		Width:            winWidth,
		Height:           winHeight,
		MinWidth:         960,
		MinHeight:        640,
		WindowStartState: startState,
		Frameless:        true,
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop:     true,
			DisableWebViewDrop: false,
		},
		AssetServer: &assetserver.Options{
			Assets:  assets,
			Handler: app.mediaHandler(),
		},
		BackgroundColour: options.NewRGB(11, 14, 23),
		OnStartup:        app.startup,
		OnDomReady:       app.domReady,
		OnBeforeClose:    app.beforeClose,
		Bind: []interface{}{
			app,
		},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
