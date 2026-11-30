package reader

import (
	"archive/zip"
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"

	"manga-reader/internal/models"
)

const zipChapterPrefix = "koma-zip://"

func isZipChapterPath(value string) bool {
	return strings.HasPrefix(value, zipChapterPrefix)
}

func zipChapterPath(archivePath, folder string) string {
	// Hex preserves case-sensitive ZIP names even in Windows' case-insensitive history keys.
	return zipChapterPrefix + archivePath + "#" + hex.EncodeToString([]byte(folder))
}

func parseZipChapterPath(value string) (archivePath, folder string, err error) {
	ref := strings.TrimPrefix(value, zipChapterPrefix)
	separator := strings.LastIndexByte(ref, '#')
	if separator > 0 {
		decoded, decodeErr := hex.DecodeString(ref[separator+1:])
		if decodeErr == nil && len(decoded) > 0 {
			return ref[:separator], string(decoded), nil
		}
	}
	return "", "", errors.New("invalid ZIP chapter path")
}

func openZipChapters(ctx context.Context, archivePath, parentDir, title, ext, selectedFolder string, archiveSize int64) ([]*loadedChapter, error) {
	zr, err := zip.OpenReader(archivePath)
	if err != nil {
		if zr != nil {
			_ = zr.Close()
		}
		return nil, fmt.Errorf("open zip %q: %w", filepath.Base(archivePath), err)
	}

	var matched []*zip.File
	for _, file := range zr.File {
		name := strings.ReplaceAll(file.Name, "\\", "/")
		if file.Mode().IsRegular() && !strings.HasPrefix(name, "/") && !IsJunkPath(name) && IsSupportedImage(name) {
			matched = append(matched, file)
		}
	}
	if len(matched) == 0 {
		_ = zr.Close()
		return nil, fmt.Errorf("no supported images found in %s", filepath.Base(archivePath))
	}

	var groups map[string][]*zip.File
	var sharedDir string
	if ext == ".zip" {
		groups, sharedDir = groupZipChapterFiles(matched)
	}
	if selectedFolder != "" && len(groups[selectedFolder]) == 0 {
		_ = zr.Close()
		return nil, fmt.Errorf("chapter %q not found in %s", selectedFolder, filepath.Base(archivePath))
	}
	if len(groups) == 0 {
		release := sync.OnceFunc(func() { _ = zr.Close() })
		ch := newZipChapter(ctx, archivePath, parentDir, title, ext, archiveSize, matched, release)
		return []*loadedChapter{ch}, nil
	}

	dirs := slices.Collect(maps.Keys(groups))
	sort.Slice(dirs, func(i, j int) bool { return NaturalPathLess(dirs[i], dirs[j]) })
	siblings := make([]models.SiblingChapter, len(dirs))
	for i, dir := range dirs {
		chapterTitle := path.Base(dir)
		if dir == sharedDir {
			chapterTitle = title
		}
		siblings[i] = models.SiblingChapter{
			Path:       zipChapterPath(archivePath, dir),
			Title:      chapterTitle,
			SourceType: "archive",
			Extension:  ext,
			Index:      i,
		}
	}

	count := len(dirs)
	if selectedFolder != "" {
		count = 1
	}
	var remaining atomic.Int64
	remaining.Store(int64(count))
	release := func() {
		if remaining.Add(-1) == 0 {
			_ = zr.Close()
		}
	}
	chapters := make([]*loadedChapter, 0, count)
	for i, dir := range dirs {
		if selectedFolder != "" && dir != selectedFolder {
			continue
		}
		sibling := siblings[i]
		ch := newZipChapter(ctx, sibling.Path, archivePath, sibling.Title, ext, archiveSize, groups[dir], sync.OnceFunc(release))
		ch.zipSiblings = siblings
		chapters = append(chapters, ch)
	}
	return chapters, nil
}

func groupZipChapterFiles(files []*zip.File) (map[string][]*zip.File, string) {
	// Ignore loose cover pages while finding the common wrapper for the chapter folders.
	var sharedDir string
	for _, file := range files {
		parent := path.Dir(strings.ReplaceAll(file.Name, "\\", "/"))
		if parent == "." {
			continue
		}
		if sharedDir == "" {
			sharedDir = parent
		}
		for sharedDir != "." && parent != sharedDir && !strings.HasPrefix(parent, sharedDir+"/") {
			sharedDir = path.Dir(sharedDir)
		}
	}
	if sharedDir == "" {
		return nil, ""
	}

	groups := make(map[string][]*zip.File)
	for _, file := range files {
		parent := path.Dir(strings.ReplaceAll(file.Name, "\\", "/"))
		dir := sharedDir
		if parent != "." && parent != sharedDir {
			relative := parent
			if sharedDir != "." {
				relative = strings.TrimPrefix(parent, sharedDir+"/")
			}
			subdir, _, _ := strings.Cut(relative, "/")
			dir = path.Join(sharedDir, subdir)
		}
		groups[dir] = append(groups[dir], file)
	}
	folders := len(groups)
	if len(groups[sharedDir]) > 0 {
		folders--
	}
	if folders < 2 {
		return nil, ""
	}
	return groups, sharedDir
}

func newZipChapter(parentCtx context.Context, chapterPath, parentDir, title, ext string, archiveSize int64, files []*zip.File, release func()) *loadedChapter {
	sort.Slice(files, func(i, j int) bool { return NaturalPathLess(files[i].Name, files[j].Name) })
	chapterID := makeChapterID("archive", chapterPath)
	pages := make([]internalPage, len(files))
	for i, file := range files {
		pages[i] = internalPage{
			index:            i,
			name:             path.Base(strings.ReplaceAll(file.Name, "\\", "/")),
			url:              pageMediaURL(chapterID, i),
			archiveEntryName: file.Name,
			sizeBytes:        int64(file.UncompressedSize64),
			modTime:          file.Modified,
			zipFile:          file,
		}
	}
	ctx, cancel := context.WithCancel(parentCtx)
	return &loadedChapter{
		summary: models.ChapterSummary{
			ID:         chapterID,
			Title:      title,
			Path:       chapterPath,
			ParentDir:  parentDir,
			SourceType: "archive",
			Extension:  ext,
			PageCount:  len(pages),
			SizeBytes:  archiveSize,
		},
		kind:       kindZip,
		pages:      pages,
		releaseZip: release,
		inflight:   make(map[int]*inflightCall),
		ctx:        ctx,
		cancel:     cancel,
	}
}
