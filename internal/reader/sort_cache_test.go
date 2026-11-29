package reader

import (
	"fmt"
	"sort"
	"testing"
)

func TestNaturalSort(t *testing.T) {
	items := []string{
		"ch10",
		"ch2",
		"ch1",
		"ch02",
		"page_10.jpg",
		"page_2.jpg",
		"002.webp",
		"001.webp",
		"فصل ۱۰",
		"فصل ۲",
		"فصل ۱",
	}

	sort.Slice(items, func(i, j int) bool {
		return NaturalLess(items[i], items[j])
	})

	assertOrder := func(a, b string) {
		t.Helper()
		ia, ib := -1, -1
		for i, v := range items {
			if v == a {
				ia = i
			}
			if v == b {
				ib = i
			}
		}
		if ia == -1 || ib == -1 || ia >= ib {
			t.Fatalf("expected %q before %q in %v", a, b, items)
		}
	}

	assertOrder("001.webp", "002.webp")
	assertOrder("ch1", "ch2")
	assertOrder("ch2", "ch10")
	assertOrder("page_2.jpg", "page_10.jpg")
	assertOrder("فصل ۱", "فصل ۲")
	assertOrder("فصل ۲", "فصل ۱۰")

	// Huge numbers should not overflow uint64.
	if !NaturalLess("img_9999999999999999999999998.webp", "img_9999999999999999999999999.webp") {
		t.Fatalf("expected natural comparison for >uint64 numbers")
	}

	// NaturalPathLess should sort directories naturally before filenames.
	paths := []string{
		"Vol 10/page_1.webp",
		"Vol 2/page_10.webp",
		"Vol 2/page_2.webp",
	}
	sort.Slice(paths, func(i, j int) bool {
		return NaturalPathLess(paths[i], paths[j])
	})
	if paths[0] != "Vol 2/page_2.webp" || paths[1] != "Vol 2/page_10.webp" || paths[2] != "Vol 10/page_1.webp" {
		t.Fatalf("unexpected path sort order: %v", paths)
	}
}

func TestFormatsAndJunkFiltering(t *testing.T) {
	supportedImgs := []string{"a.png", "a.JPG", "a.jpeg", "a.WebP", "a.gif", "a.bmp", "a.avif"}
	for _, f := range supportedImgs {
		if !IsSupportedImage(f) {
			t.Fatalf("expected %q to be supported image", f)
		}
	}
	if IsSupportedImage("notes.txt") || IsSupportedImage("chapter.cbz") {
		t.Fatalf("unexpected supported image detection")
	}

	supportedArcs := []string{"a.zip", "a.CBZ", "a.rar", "a.CBR", "a.7z", "a.cb7"}
	for _, f := range supportedArcs {
		if !IsSupportedArchive(f) {
			t.Fatalf("expected %q to be supported archive", f)
		}
	}

	junk := []string{
		"__MACOSX/page_1.webp",
		"folder/__MACOSX/._001.jpg",
		"Chapter 1/._page1.webp",
		".DS_Store",
		"sub/Thumbs.db",
		"desktop.ini",
	}
	for _, j := range junk {
		if !IsJunkPath(j) {
			t.Fatalf("expected %q to be detected as junk", j)
		}
	}
	if IsJunkPath("Chapter 1/001.webp") {
		t.Fatalf("did not expect valid page to be marked junk")
	}

	// DetectImageMIME verifies magic bytes over misleading extension and handles AVIF.
	pngBytes := makePNGBytes(t, 4, 4)
	if got := DetectImageMIME("misnamed.jpg", pngBytes); got != "image/png" {
		t.Fatalf("expected sniffed image/png, got %q", got)
	}
	webpBytes := makeWebPBytes(10, 20)
	if got := DetectImageMIME("page.webp", webpBytes); got != "image/webp" {
		t.Fatalf("expected image/webp, got %q", got)
	}
	avifHeader := []byte{0, 0, 0, 16, 'f', 't', 'y', 'p', 'a', 'v', 'i', 'f', 0, 0, 0, 0}
	if got := DetectImageMIME("page.avif", avifHeader); got != "image/avif" {
		t.Fatalf("expected image/avif, got %q", got)
	}
}

func TestLRUCacheEvictionAndDeleteChapter(t *testing.T) {
	cache := NewLRUCache(100)
	cache.Set("ch1", "ch1:0", make([]byte, 40))
	cache.Set("ch1", "ch1:1", make([]byte, 40))

	// Access ch1:0 so ch1:1 becomes LRU.
	if _, ok := cache.Get("ch1:0"); !ok {
		t.Fatalf("expected ch1:0 hit")
	}

	// Inserting 40 bytes should evict ch1:1 (oldest), keeping ch1:0 and ch2:0 (total 80 <= 100).
	cache.Set("ch2", "ch2:0", make([]byte, 40))
	if _, ok := cache.Get("ch1:1"); ok {
		t.Fatalf("expected ch1:1 to be evicted")
	}
	if _, ok := cache.Get("ch1:0"); !ok {
		t.Fatalf("expected ch1:0 to remain cached")
	}
	if count, bytes := cache.Stats(); count != 2 || bytes != 80 {
		t.Fatalf("expected 2 entries / 80 bytes, got %d / %d", count, bytes)
	}

	// Oversized single entry (> maxBytes) should be skipped without wiping cache.
	cache.Set("ch2", "ch2:big", make([]byte, 150))
	if _, ok := cache.Get("ch2:big"); ok {
		t.Fatalf("expected oversized item not cached")
	}
	if _, ok := cache.Get("ch1:0"); !ok {
		t.Fatalf("expected existing entry intact after oversized skip")
	}

	// DeleteChapter removes only ch1 entries.
	cache.DeleteChapter("ch1")
	if _, ok := cache.Get("ch1:0"); ok {
		t.Fatalf("expected ch1:0 deleted")
	}
	if _, ok := cache.Get("ch2:0"); !ok {
		t.Fatalf("expected ch2:0 preserved")
	}

	// Stress sequential inserts stay strictly under budget.
	for i := 0; i < 20; i++ {
		cache.Set("ch3", fmt.Sprintf("ch3:%d", i), make([]byte, 30))
	}
	if _, bytes := cache.Stats(); bytes > 100 {
		t.Fatalf("cache budget exceeded: %d > 100", bytes)
	}
}
