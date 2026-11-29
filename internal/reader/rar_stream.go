package reader

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"

	"github.com/nwaples/rardecode/v2"
)

type rarPass struct {
	ctx    context.Context
	cancel context.CancelFunc

	mu      sync.Mutex
	readyCh []chan struct{}
	closed  []bool
	errs    []error
	doneCh  chan struct{}
}

type rarManager struct {
	chapterID   string
	archivePath string
	cache       *LRUCache
	pages       []internalPage
	hasSolid    bool

	mu   sync.Mutex
	pass *rarPass
	onCached func(pageIndex int, data []byte)
}

func newRARManager(chapterID, archivePath string, cache *LRUCache, pages []internalPage, hasSolid bool, onCached func(int, []byte)) *rarManager {
	return &rarManager{
		chapterID:   chapterID,
		archivePath: archivePath,
		cache:       cache,
		pages:       pages,
		hasSolid:    hasSolid,
		onCached:    onCached,
	}
}

// StartBackground ensures a single cancelable sequential decompression pass is running.
func (m *rarManager) StartBackground(parentCtx context.Context) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.pass != nil {
		select {
		case <-m.pass.doneCh:
			// Previous pass already completed; don't re-run unless a cache miss asks for it.
			return
		default:
			// Already streaming.
			return
		}
	}
	m.startPassLocked(parentCtx)
}

func (m *rarManager) ensureRunningPass(parentCtx context.Context) *rarPass {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.pass != nil {
		select {
		case <-m.pass.doneCh:
			// Previous pass ended and page was evicted from LRU or failed; start fresh pass.
		default:
			return m.pass
		}
	}
	return m.startPassLocked(parentCtx)
}

func (m *rarManager) startPassLocked(parentCtx context.Context) *rarPass {
	ctx, cancel := context.WithCancel(parentCtx)
	n := len(m.pages)
	p := &rarPass{
		ctx:     ctx,
		cancel:  cancel,
		readyCh: make([]chan struct{}, n),
		closed:  make([]bool, n),
		errs:    make([]error, n),
		doneCh:  make(chan struct{}),
	}
	for i := 0; i < n; i++ {
		p.readyCh[i] = make(chan struct{})
	}
	m.pass = p
	go m.runPass(p)
	return p
}

func (m *rarManager) runPass(p *rarPass) {
	defer close(p.doneCh)

	rr, err := rardecode.OpenReader(m.archivePath)
	if err != nil {
		p.failRemaining(fmt.Errorf("open rar reader: %w", err))
		return
	}
	defer rr.Close()

	// Map exact archive entry names (preserving queue order if duplicate names exist) to page indices.
	byName := make(map[string][]int, len(m.pages))
	for i, pg := range m.pages {
		byName[pg.archiveEntryName] = append(byName[pg.archiveEntryName], i)
	}

	for {
		if p.ctx.Err() != nil {
			p.failRemaining(p.ctx.Err())
			return
		}

		hdr, err := rr.Next()
		if err != nil {
			if errors.Is(err, io.EOF) {
				p.failRemaining(errors.New("rar entry not found during stream"))
				return
			}
			p.failRemaining(fmt.Errorf("read rar header: %w", err))
			return
		}
		if hdr.IsDir {
			continue
		}

		queue := byName[hdr.Name]
		if len(queue) == 0 {
			continue
		}
		idx := queue[0]
		byName[hdr.Name] = queue[1:]

		key := pageCacheKey(m.chapterID, idx)
		if _, already := m.cache.Get(key); already {
			p.markReady(idx, nil)
			continue
		}

		data, readErr := io.ReadAll(rr)
		if readErr != nil {
			p.markReady(idx, fmt.Errorf("decompress rar page %d: %w", idx, readErr))
			continue
		}

		m.cache.Set(m.chapterID, key, data)
		if m.onCached != nil {
			m.onCached(idx, data)
		}
		p.markReady(idx, nil)
	}
}

func (p *rarPass) markReady(idx int, err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if idx < 0 || idx >= len(p.readyCh) || p.closed[idx] {
		return
	}
	p.errs[idx] = err
	p.closed[idx] = true
	close(p.readyCh[idx])
}

func (p *rarPass) failRemaining(err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for i := range p.readyCh {
		if !p.closed[i] {
			p.errs[i] = err
			p.closed[i] = true
			close(p.readyCh[i])
		}
	}
}

func (p *rarPass) waitForPage(ctx context.Context, idx int) error {
	if idx < 0 || idx >= len(p.readyCh) {
		return fmt.Errorf("page index %d out of range", idx)
	}
	select {
	case <-p.readyCh[idx]:
		p.mu.Lock()
		err := p.errs[idx]
		p.mu.Unlock()
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

// ReadPage reads a page from cache, directly (for non-solid RAR), or from the sequential pass.
func (m *rarManager) ReadPage(ctx context.Context, chapterCtx context.Context, idx int) ([]byte, error) {
	if idx < 0 || idx >= len(m.pages) {
		return nil, fmt.Errorf("page index %d out of range", idx)
	}

	key := pageCacheKey(m.chapterID, idx)
	if data, ok := m.cache.Get(key); ok {
		return data, nil
	}

	pg := m.pages[idx]
	// For non-solid RAR entries, allow fast direct random access without waiting for earlier pages.
	if !m.hasSolid && pg.rarFile != nil && !pg.rarFile.Solid {
		rc, err := pg.rarFile.Open()
		if err == nil {
			data, readErr := io.ReadAll(rc)
			_ = rc.Close()
			if readErr == nil {
				m.cache.Set(m.chapterID, key, data)
				if m.onCached != nil {
					m.onCached(idx, data)
				}
				return data, nil
			}
		}
		// Fall through to sequential pass if direct Open returns ErrSolidOpen or transient error.
	}

	pass := m.ensureRunningPass(chapterCtx)
	if err := pass.waitForPage(ctx, idx); err != nil {
		return nil, err
	}
	if data, ok := m.cache.Get(key); ok {
		return data, nil
	}

	// If LRU evicted the page right after pass finished (e.g., tight budget), start a fresh pass once.
	m.mu.Lock()
	pass = m.startPassLocked(chapterCtx)
	m.mu.Unlock()
	if err := pass.waitForPage(ctx, idx); err != nil {
		return nil, err
	}
	if data, ok := m.cache.Get(key); ok {
		return data, nil
	}
	return nil, fmt.Errorf("rar page %d missing from cache after decompression", idx)
}

// Close cancels any active sequential pass.
func (m *rarManager) Close() {
	m.mu.Lock()
	p := m.pass
	m.mu.Unlock()
	if p != nil {
		p.cancel()
	}
}
