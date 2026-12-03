package main

import (
	"embed"
	"log"
	"net/http"
	"runtime"
	"strings"
	"sync/atomic"

	"manga-reader/internal/models"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

func init() {
	application.RegisterEvent[*models.OpenResult]("files-dropped")
	application.RegisterEvent[models.OpenProgressEvent]("open-progress")
	application.RegisterEvent[models.CoverReadyEvent]("cover-ready")
}

var mobileMainStarted atomic.Bool

const (
	minWindowWidth  = 240
	minWindowHeight = 320
)

func main() {
	isMobile := runtime.GOOS == "android" || runtime.GOOS == "ios"
	if isMobile && mobileMainStarted.Swap(true) {
		// On Android, recreating MainActivity within a warm process invokes nativeInit()
		// again after updating the JNI bridge reference. The Wails app singleton and HTTP
		// services are already running, so returning here avoids a duplicate app.Run() crash.
		return
	}

	svc := NewKomaService()
	settings := svc.GetSettings()

	winWidth := 1360
	winHeight := 860
	if settings.WindowWidth >= minWindowWidth && settings.WindowHeight >= minWindowHeight {
		winWidth = settings.WindowWidth
		winHeight = settings.WindowHeight
	}
	startState := application.WindowStateNormal
	if settings.WindowMaximized {
		startState = application.WindowStateMaximised
	}

	app := application.New(application.Options{
		Name:        appName,
		Description: "Fast offline Manga & Comic Reader",
		Services: []application.Service{
			application.NewService(svc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
			Middleware: func(next http.Handler) http.Handler {
				media := svc.mediaHandler()
				return http.HandlerFunc(func(rw http.ResponseWriter, req *http.Request) {
					if strings.HasPrefix(req.URL.Path, "/manga-media/") {
						media.ServeHTTP(rw, req)
						return
					}
					next.ServeHTTP(rw, req)
				})
			},
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		Linux: application.LinuxOptions{
			ProgramName:   appName,
			ApplicationID: "com.esmailmkh.koma",
		},
		Android: application.AndroidOptions{
			BackgroundColour: application.NewRGB(11, 14, 23),
		},
	})

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "main",
		Title:            appName,
		Width:            winWidth,
		Height:           winHeight,
		MinWidth:         minWindowWidth,
		MinHeight:        minWindowHeight,
		StartState:       startState,
		Frameless:        !isMobile,
		EnableFileDrop:   !isMobile,
		BackgroundColour: application.NewRGB(11, 14, 23),
		URL:              "/",
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropNormal,
			TitleBar: application.MacTitleBarHiddenInset,
		},
		Windows: application.WindowsWindow{
			Theme: application.Dark,
		},
	})

	if !isMobile {
		win.RegisterHook(events.Common.WindowClosing, func(_ *application.WindowEvent) {
			svc.saveWindowGeometry(win)
		})

		win.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
			svc.handleDroppedPaths(event.Context().DroppedFiles())
		})
	}

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
