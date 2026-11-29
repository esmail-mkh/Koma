package reader

import (
	"container/list"
	"sync"
)

const (
	// DefaultCacheBudgetBytes caps the in-memory page LRU cache at 384 MiB.
	DefaultCacheBudgetBytes int64 = 384 * 1024 * 1024
)

type cacheEntry struct {
	chapterID string
	key       string
	data      []byte
	size      int64
}

// LRUCache is a thread-safe byte-bounded LRU cache indexed by page key and tracked per chapter.
type LRUCache struct {
	mu        sync.Mutex
	maxBytes  int64
	usedBytes int64
	ll        *list.List
	items     map[string]*list.Element
	byChapter map[string]map[string]struct{}
}

// NewLRUCache creates an LRU cache bounded to maxBytes.
func NewLRUCache(maxBytes int64) *LRUCache {
	if maxBytes <= 0 {
		maxBytes = DefaultCacheBudgetBytes
	}
	return &LRUCache{
		maxBytes:  maxBytes,
		ll:        list.New(),
		items:     make(map[string]*list.Element),
		byChapter: make(map[string]map[string]struct{}),
	}
}

// Get retrieves a cached page byte slice and marks it as most recently used.
func (c *LRUCache) Get(key string) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	elem, ok := c.items[key]
	if !ok {
		return nil, false
	}
	c.ll.MoveToFront(elem)
	return elem.Value.(*cacheEntry).data, true
}

// Set stores a page byte slice in the cache, evicting LRU entries if needed to stay within budget.
func (c *LRUCache) Set(chapterID, key string, data []byte) {
	size := int64(len(data))
	if size <= 0 || size > c.maxBytes {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	if elem, ok := c.items[key]; ok {
		entry := elem.Value.(*cacheEntry)
		c.usedBytes -= entry.size
		entry.data = data
		entry.size = size
		c.usedBytes += size
		c.ll.MoveToFront(elem)
		c.evictLocked()
		return
	}

	entry := &cacheEntry{
		chapterID: chapterID,
		key:       key,
		data:      data,
		size:      size,
	}
	elem := c.ll.PushFront(entry)
	c.items[key] = elem
	c.usedBytes += size

	chapSet := c.byChapter[chapterID]
	if chapSet == nil {
		chapSet = make(map[string]struct{})
		c.byChapter[chapterID] = chapSet
	}
	chapSet[key] = struct{}{}

	c.evictLocked()
}

// DeleteChapter removes all cached entries belonging to chapterID.
func (c *LRUCache) DeleteChapter(chapterID string) {
	c.mu.Lock()
	defer c.mu.Unlock()

	keys := c.byChapter[chapterID]
	for key := range keys {
		if elem, ok := c.items[key]; ok {
			c.removeElementLocked(elem)
		}
	}
	delete(c.byChapter, chapterID)
}

// Clear drops all cached entries.
func (c *LRUCache) Clear() {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.ll.Init()
	c.items = make(map[string]*list.Element)
	c.byChapter = make(map[string]map[string]struct{})
	c.usedBytes = 0
}

// Stats returns the current entry count and total bytes stored.
func (c *LRUCache) Stats() (count int, usedBytes int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.ll.Len(), c.usedBytes
}

func (c *LRUCache) evictLocked() {
	for c.usedBytes > c.maxBytes && c.ll.Len() > 0 {
		back := c.ll.Back()
		if back == nil {
			break
		}
		c.removeElementLocked(back)
	}
}

func (c *LRUCache) removeElementLocked(elem *list.Element) {
	c.ll.Remove(elem)
	entry := elem.Value.(*cacheEntry)
	delete(c.items, entry.key)
	c.usedBytes -= entry.size
	if chapSet := c.byChapter[entry.chapterID]; chapSet != nil {
		delete(chapSet, entry.key)
		if len(chapSet) == 0 {
			delete(c.byChapter, entry.chapterID)
		}
	}
}
