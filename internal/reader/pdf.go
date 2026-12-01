package reader

import (
	"bytes"
	"compress/zlib"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"manga-reader/internal/models"
)

const (
	pdfHeaderScanBytes    = 1024
	pdfTailScanBytes      = 64 * 1024
	pdfMaxObjReadBytes    = 2 * 1024 * 1024
	pdfMaxStreamBytes     = 16 * 1024 * 1024
	pdfMaxXRefRevisions   = 32
	pdfMaxPagesInspect    = 10000
	pdfMaxPageTreeDepth   = 64
	pdfMaxObjNum          = 5000000
	pdfMaxStreamChunkSize = 4 << 20
)

type pdfMeta struct {
	PageCount int
	Dims      []models.PageDimension
}

type pdfXRefEntry struct {
	compressed bool
	offset     int64 // byte offset when uncompressed; ObjStm obj number when compressed
	indexInStm int   // index inside ObjStm when compressed
}

type pdfParser struct {
	f         *os.File
	size      int64
	xref      map[int]pdfXRefEntry
	objStms   map[int]map[int][]byte
	encrypted bool
}

// inspectPDFFile validates the PDF header and attempts a fast tail/page-tree metadata scan.
// If the file is not a PDF, it returns an error. If the PDF uses unsupported/encrypted
// structures, it returns zero page count with nil error so the frontend PDF engine handles it.
func inspectPDFFile(path string) (pdfMeta, error) {
	f, err := os.Open(path)
	if err != nil {
		return pdfMeta{}, fmt.Errorf("open pdf %q: %w", filepath.Base(path), err)
	}
	defer f.Close()

	st, err := f.Stat()
	if err != nil {
		return pdfMeta{}, fmt.Errorf("stat pdf %q: %w", filepath.Base(path), err)
	}
	if st.IsDir() || st.Size() == 0 {
		return pdfMeta{}, fmt.Errorf("invalid PDF file: %s", filepath.Base(path))
	}

	var head [pdfHeaderScanBytes]byte
	n, readErr := io.ReadFull(f, head[:])
	if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
		return pdfMeta{}, fmt.Errorf("read pdf %q: %w", filepath.Base(path), readErr)
	}
	if !bytes.Contains(head[:n], []byte("%PDF-")) {
		return pdfMeta{}, fmt.Errorf("invalid PDF file: %s", filepath.Base(path))
	}

	p := &pdfParser{
		f:       f,
		size:    st.Size(),
		xref:    make(map[int]pdfXRefEntry),
		objStms: make(map[int]map[int][]byte),
	}

	rootObj, ok := p.loadXRefAndRoot()
	if !ok || p.encrypted || rootObj <= 0 {
		return pdfMeta{}, nil
	}

	catalogData, ok := p.readIndirectObject(rootObj)
	if !ok {
		return pdfMeta{}, nil
	}
	catalogDict, _ := parseFirstDict(catalogData)
	pagesRef, ok := parseRefValue(catalogDict["Pages"])
	if !ok || pagesRef <= 0 {
		return pdfMeta{}, nil
	}

	pagesData, ok := p.readIndirectObject(pagesRef)
	if !ok {
		return pdfMeta{}, nil
	}
	pagesDict, _ := parseFirstDict(pagesData)
	topCount, hasCount := parseIntValue(pagesDict["Count"])
	if !hasCount || topCount <= 0 || topCount > pdfMaxPagesInspect {
		return pdfMeta{}, nil
	}

	dims := make([]models.PageDimension, 0, topCount)
	visited := make(map[int]bool)
	p.walkPages(pagesRef, nil, nil, 0, 0, visited, &dims)

	if len(dims) == topCount {
		return pdfMeta{PageCount: topCount, Dims: dims}, nil
	}
	// If partial or mismatched page tree walk occurred, still report accurate PageCount
	// with zeroed missing dimensions so the frontend PDF renderer fills remaining dims.
	padded := make([]models.PageDimension, topCount)
	copy(padded, dims)
	return pdfMeta{PageCount: topCount, Dims: padded}, nil
}

func (p *pdfParser) readRange(offset int64, length int) ([]byte, error) {
	if offset < 0 || offset >= p.size || length <= 0 {
		return nil, io.EOF
	}
	avail := p.size - offset
	if int64(length) > avail {
		length = int(avail)
	}
	buf := make([]byte, length)
	n, err := p.f.ReadAt(buf, offset)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	return buf[:n], nil
}

func (p *pdfParser) findStartXRef() (int64, bool) {
	tailSize := int64(pdfTailScanBytes)
	if tailSize > p.size {
		tailSize = p.size
	}
	tail, err := p.readRange(p.size-tailSize, int(tailSize))
	if err != nil || len(tail) == 0 {
		return 0, false
	}
	idx := bytes.LastIndex(tail, []byte("startxref"))
	if idx < 0 {
		return 0, false
	}
	rest := tail[idx+len("startxref"):]
	rest = skipPDFWhitespaceAndComments(rest)
	tok, _ := readPDFToken(rest)
	val, err := strconv.ParseInt(tok, 10, 64)
	if err != nil || val < 0 || val >= p.size {
		return 0, false
	}
	return val, true
}

func (p *pdfParser) loadXRefAndRoot() (int, bool) {
	startOff, ok := p.findStartXRef()
	if !ok {
		return 0, false
	}

	queue := []int64{startOff}
	seenOffsets := make(map[int64]bool)
	rootObj := 0

	for len(queue) > 0 && len(seenOffsets) < pdfMaxXRefRevisions {
		off := queue[0]
		queue = queue[1:]
		if off < 0 || off >= p.size || seenOffsets[off] {
			continue
		}
		seenOffsets[off] = true

		head, err := p.readRange(off, 4096)
		if err != nil || len(head) == 0 {
			continue
		}
		trimmed := skipPDFWhitespaceAndComments(head)
		if bytes.HasPrefix(trimmed, []byte("xref")) {
			trailerDict, parsedOK := p.parseClassicXRef(off)
			if !parsedOK {
				continue
			}
			if _, hasEnc := trailerDict["Encrypt"]; hasEnc {
				p.encrypted = true
				return 0, true
			}
			if rootObj == 0 {
				if r, rOK := parseRefValue(trailerDict["Root"]); rOK {
					rootObj = r
				}
			}
			if stmOff, hasStm := parseInt64Value(trailerDict["XRefStm"]); hasStm && stmOff > 0 {
				queue = append(queue, stmOff)
			}
			if prevOff, hasPrev := parseInt64Value(trailerDict["Prev"]); hasPrev && prevOff > 0 {
				queue = append(queue, prevOff)
			}
		} else {
			xrefDict, parsedOK := p.parseXRefStream(off)
			if !parsedOK {
				continue
			}
			if _, hasEnc := xrefDict["Encrypt"]; hasEnc {
				p.encrypted = true
				return 0, true
			}
			if rootObj == 0 {
				if r, rOK := parseRefValue(xrefDict["Root"]); rOK {
					rootObj = r
				}
			}
			if prevOff, hasPrev := parseInt64Value(xrefDict["Prev"]); hasPrev && prevOff > 0 {
				queue = append(queue, prevOff)
			}
		}
	}

	return rootObj, rootObj > 0
}

func (p *pdfParser) parseClassicXRef(off int64) (map[string]string, bool) {
	// Read xref chunks incrementally until "trailer" is found.
	var buf []byte
	readOff := off
	trailerPos := -1
	for len(buf) < pdfMaxStreamBytes && readOff < p.size {
		chunk, err := p.readRange(readOff, 65536)
		if err != nil || len(chunk) == 0 {
			break
		}
		buf = append(buf, chunk...)
		readOff += int64(len(chunk))
		if pos := bytes.Index(buf, []byte("trailer")); pos >= 0 {
			// Ensure we also capture the full trailer dict.
			if bytes.Contains(buf[pos:], []byte(">>")) {
				trailerPos = pos
				break
			}
		}
	}
	if trailerPos < 0 {
		return nil, false
	}

	xrefBody := buf[:trailerPos]
	trailerBody := buf[trailerPos+len("trailer"):]
	trailerDict, _ := parseFirstDict(trailerBody)

	pos := 0
	xrefStart := bytes.Index(xrefBody, []byte("xref"))
	if xrefStart < 0 {
		return nil, false
	}
	pos = xrefStart + len("xref")

	for pos < len(xrefBody) {
		rest := skipPDFWhitespaceAndComments(xrefBody[pos:])
		consumed := len(xrefBody) - len(rest)
		pos = consumed
		if pos >= len(xrefBody) {
			break
		}
		tok1, rem1 := readPDFToken(xrefBody[pos:])
		tok2, rem2 := readPDFToken(skipPDFWhitespaceAndComments(rem1))
		startNum, err1 := strconv.Atoi(tok1)
		count, err2 := strconv.Atoi(tok2)
		if err1 != nil || err2 != nil || startNum < 0 || count < 0 || startNum > pdfMaxObjNum || count > pdfMaxObjNum {
			break
		}
		pos = len(xrefBody) - len(rem2)
		for i := 0; i < count && pos < len(xrefBody); i++ {
			restEntry := skipPDFWhitespaceAndComments(xrefBody[pos:])
			pos = len(xrefBody) - len(restEntry)
			offTok, remA := readPDFToken(xrefBody[pos:])
			genTok, remB := readPDFToken(skipPDFWhitespaceAndComments(remA))
			flagTok, remC := readPDFToken(skipPDFWhitespaceAndComments(remB))
			pos = len(xrefBody) - len(remC)

			entryOff, errOff := strconv.ParseInt(offTok, 10, 64)
			_, errGen := strconv.Atoi(genTok)
			if errOff != nil || errGen != nil {
				return trailerDict, len(p.xref) > 0
			}
			objNum := startNum + i
			if flagTok == "n" && entryOff > 0 {
				if _, exists := p.xref[objNum]; !exists {
					p.xref[objNum] = pdfXRefEntry{offset: entryOff}
				}
			} else if flagTok == "f" {
				if _, exists := p.xref[objNum]; !exists {
					p.xref[objNum] = pdfXRefEntry{offset: -1}
				}
			}
		}
	}

	return trailerDict, true
}

func (p *pdfParser) parseXRefStream(off int64) (map[string]string, bool) {
	raw, err := p.readRange(off, 4096)
	if err != nil || len(raw) == 0 {
		return nil, false
	}

	dict, afterDict, ok := parseIndirectObjDictAndRest(raw)
	if !ok {
		return nil, false
	}
	if !strings.EqualFold(strings.TrimPrefix(dict["Type"], "/"), "XRef") {
		return nil, false
	}

	streamStartInRaw := findStreamDataOffset(raw, len(raw)-len(afterDict))
	if streamStartInRaw < 0 {
		return nil, false
	}

	streamLen, hasLen := parseIntValue(dict["Length"])
	if !hasLen || streamLen <= 0 || streamLen > pdfMaxStreamBytes {
		return nil, false
	}

	streamData, err := p.readRange(off+int64(streamStartInRaw), streamLen)
	if err != nil || len(streamData) < streamLen {
		return nil, false
	}

	decoded, ok := decodePDFStream(streamData, dict)
	if !ok {
		return nil, false
	}

	widths := parseIntArray(dict["W"])
	if len(widths) != 3 {
		return nil, false
	}
	entrySize := widths[0] + widths[1] + widths[2]
	if entrySize <= 0 || entrySize > 32 {
		return nil, false
	}

	sizeVal, hasSize := parseIntValue(dict["Size"])
	indexArr := parseIntArray(dict["Index"])
	if len(indexArr) == 0 || len(indexArr)%2 != 0 {
		if !hasSize || sizeVal <= 0 {
			return nil, false
		}
		indexArr = []int{0, sizeVal}
	}

	pos := 0
	for pair := 0; pair+1 < len(indexArr); pair += 2 {
		startObj := indexArr[pair]
		count := indexArr[pair+1]
		if startObj < 0 || count < 0 || startObj > pdfMaxObjNum || count > pdfMaxObjNum {
			break
		}
		for i := 0; i < count; i++ {
			if pos+entrySize > len(decoded) {
				break
			}
			rec := decoded[pos : pos+entrySize]
			pos += entrySize

			ftype := 1
			if widths[0] > 0 {
				ftype = int(readBigEndianUint(rec[:widths[0]]))
			}
			f2 := readBigEndianUint(rec[widths[0] : widths[0]+widths[1]])
			f3 := int(readBigEndianUint(rec[widths[0]+widths[1] : entrySize]))

			objNum := startObj + i
			if _, exists := p.xref[objNum]; exists {
				continue
			}
			switch ftype {
			case 0:
				p.xref[objNum] = pdfXRefEntry{offset: -1}
			case 1:
				p.xref[objNum] = pdfXRefEntry{offset: int64(f2)}
			case 2:
				p.xref[objNum] = pdfXRefEntry{
					compressed: true,
					offset:     int64(f2),
					indexInStm: f3,
				}
			}
		}
	}

	return dict, true
}

func (p *pdfParser) readIndirectObject(objNum int) ([]byte, bool) {
	entry, ok := p.xref[objNum]
	if !ok || entry.offset < 0 {
		return nil, false
	}

	if entry.compressed {
		return p.readFromObjStm(int(entry.offset), objNum)
	}

	raw, err := p.readRange(entry.offset, 65536)
	if err != nil || len(raw) == 0 {
		return nil, false
	}

	// Read until endobj if object spans >64KB (within pdfMaxObjReadBytes cap).
	if !bytes.Contains(raw, []byte("endobj")) {
		raw, err = p.readRange(entry.offset, pdfMaxObjReadBytes)
		if err != nil || len(raw) == 0 {
			return nil, false
		}
	}

	// Strip "N G obj" prefix and trailing "endobj" if present.
	start := skipObjectHeader(raw)
	body := raw[start:]
	if endIdx := bytes.Index(body, []byte("endobj")); endIdx >= 0 {
		body = body[:endIdx]
	}
	return body, true
}

func (p *pdfParser) readFromObjStm(stmObjNum, targetObjNum int) ([]byte, bool) {
	if cached, ok := p.objStms[stmObjNum]; ok {
		b, found := cached[targetObjNum]
		return b, found
	}

	stmEntry, ok := p.xref[stmObjNum]
	if !ok || stmEntry.compressed || stmEntry.offset <= 0 {
		return nil, false
	}

	head, err := p.readRange(stmEntry.offset, 4096)
	if err != nil || len(head) == 0 {
		return nil, false
	}
	dict, afterDict, ok := parseIndirectObjDictAndRest(head)
	if !ok {
		return nil, false
	}
	stmStart := findStreamDataOffset(head, len(head)-len(afterDict))
	if stmStart < 0 {
		return nil, false
	}

	stmLen, hasLen := parseIntValue(dict["Length"])
	if !hasLen || stmLen <= 0 || stmLen > pdfMaxStreamBytes {
		return nil, false
	}
	firstOff, hasFirst := parseIntValue(dict["First"])
	nCount, hasN := parseIntValue(dict["N"])
	if !hasFirst || !hasN || firstOff <= 0 || nCount <= 0 || nCount > 100000 {
		return nil, false
	}

	rawStream, err := p.readRange(stmEntry.offset+int64(stmStart), stmLen)
	if err != nil || len(rawStream) < stmLen {
		return nil, false
	}
	decoded, ok := decodePDFStream(rawStream, dict)
	if !ok || firstOff > len(decoded) {
		return nil, false
	}

	headerTokens := parseIntArrayFromTokens(decoded[:firstOff], nCount*2)
	if len(headerTokens) < 2 {
		return nil, false
	}

	pairs := len(headerTokens) / 2
	stmMap := make(map[int][]byte, pairs)
	for i := 0; i < pairs; i++ {
		num := headerTokens[i*2]
		relOff := firstOff + headerTokens[i*2+1]
		if relOff < firstOff || relOff >= len(decoded) {
			continue
		}
		endOff := len(decoded)
		if i+1 < pairs {
			nextOff := firstOff + headerTokens[(i+1)*2+1]
			if nextOff > relOff && nextOff <= len(decoded) {
				endOff = nextOff
			}
		}
		stmMap[num] = decoded[relOff:endOff]
	}

	p.objStms[stmObjNum] = stmMap
	b, found := stmMap[targetObjNum]
	return b, found
}

func (p *pdfParser) walkPages(
	nodeObj int,
	inheritedMediaBox *[4]float64,
	inheritedCropBox *[4]float64,
	inheritedRotate int,
	depth int,
	visited map[int]bool,
	out *[]models.PageDimension,
) {
	if depth > pdfMaxPageTreeDepth || len(*out) >= pdfMaxPagesInspect || visited[nodeObj] {
		return
	}
	visited[nodeObj] = true

	data, ok := p.readIndirectObject(nodeObj)
	if !ok {
		return
	}
	dict, _ := parseFirstDict(data)
	if len(dict) == 0 {
		return
	}

	mediaBox := inheritedMediaBox
	if mb, ok := parseBoxValue(dict["MediaBox"]); ok {
		mediaBox = &mb
	}
	cropBox := inheritedCropBox
	if cb, ok := parseBoxValue(dict["CropBox"]); ok {
		cropBox = &cb
	}
	rotate := inheritedRotate
	if rot, ok := parseIntValue(dict["Rotate"]); ok {
		rotate = rot
	}

	nodeType := strings.TrimPrefix(strings.TrimSpace(dict["Type"]), "/")
	if kidsRaw, hasKids := dict["Kids"]; hasKids && !strings.EqualFold(nodeType, "Page") {
		kids := parseRefArray(kidsRaw)
		for _, kidObj := range kids {
			if len(*out) >= pdfMaxPagesInspect {
				return
			}
			p.walkPages(kidObj, mediaBox, cropBox, rotate, depth+1, visited, out)
		}
		return
	}

	// Leaf Page node
	var box *[4]float64
	if cropBox != nil {
		box = cropBox
	} else {
		box = mediaBox
	}
	var dim models.PageDimension
	if box != nil {
		w := math.Abs(box[2] - box[0])
		h := math.Abs(box[3] - box[1])
		normRot := ((rotate % 360) + 360) % 360
		if normRot == 90 || normRot == 270 {
			w, h = h, w
		}
		if w > 0 && h > 0 {
			dim.Width = max(1, int(math.Round(w)))
			dim.Height = max(1, int(math.Round(h)))
		}
	}
	*out = append(*out, dim)
}

func decodePDFStream(raw []byte, dict map[string]string) ([]byte, bool) {
	filterRaw := strings.TrimSpace(dict["Filter"])
	data := raw

	if filterRaw != "" {
		// Handle single /FlateDecode or [/FlateDecode].
		cleaned := strings.Trim(filterRaw, "[] ")
		if cleaned != "" && !strings.EqualFold(strings.TrimPrefix(cleaned, "/"), "FlateDecode") &&
			!strings.EqualFold(strings.TrimPrefix(cleaned, "/"), "Fl") {
			return nil, false
		}
		zr, err := zlib.NewReader(bytes.NewReader(raw))
		if err != nil {
			return nil, false
		}
		decompressed, err := io.ReadAll(io.LimitReader(zr, pdfMaxStreamBytes+1))
		_ = zr.Close()
		if err != nil || len(decompressed) > pdfMaxStreamBytes {
			return nil, false
		}
		data = decompressed
	}

	if dpRaw, hasDP := dict["DecodeParms"]; hasDP {
		dpDict, _ := parseFirstDict([]byte(dpRaw))
		predictor, _ := parseIntValue(dpDict["Predictor"])
		if predictor >= 10 {
			cols, hasCols := parseIntValue(dpDict["Columns"])
			if !hasCols || cols <= 0 {
				cols = 1
			}
			colors, hasColors := parseIntValue(dpDict["Colors"])
			if !hasColors || colors <= 0 {
				colors = 1
			}
			bpc, hasBpc := parseIntValue(dpDict["BitsPerComponent"])
			if !hasBpc || bpc <= 0 {
				bpc = 8
			}
			bpp := (colors*bpc + 7) / 8
			if bpp < 1 {
				bpp = 1
			}
			unfiltered, ok := unfilterPNGPredictor(data, cols*bpp, bpp)
			if !ok {
				return nil, false
			}
			data = unfiltered
		}
	}

	return data, true
}

func unfilterPNGPredictor(data []byte, rowBytes, bpp int) ([]byte, bool) {
	if rowBytes <= 0 || bpp <= 0 {
		return nil, false
	}
	stride := rowBytes + 1
	if len(data)%stride != 0 {
		return nil, false
	}
	rows := len(data) / stride
	out := make([]byte, rows*rowBytes)
	var prev []byte

	for r := 0; r < rows; r++ {
		src := data[r*stride : (r+1)*stride]
		filterType := src[0]
		row := src[1:]
		dst := out[r*rowBytes : (r+1)*rowBytes]

		switch filterType {
		case 0: // None
			copy(dst, row)
		case 1: // Sub
			for i := 0; i < rowBytes; i++ {
				var left byte
				if i >= bpp {
					left = dst[i-bpp]
				}
				dst[i] = row[i] + left
			}
		case 2: // Up
			for i := 0; i < rowBytes; i++ {
				var up byte
				if prev != nil {
					up = prev[i]
				}
				dst[i] = row[i] + up
			}
		case 3: // Average
			for i := 0; i < rowBytes; i++ {
				var left, up int
				if i >= bpp {
					left = int(dst[i-bpp])
				}
				if prev != nil {
					up = int(prev[i])
				}
				dst[i] = row[i] + byte((left+up)/2)
			}
		case 4: // Paeth
			for i := 0; i < rowBytes; i++ {
				var left, up, upLeft int
				if i >= bpp {
					left = int(dst[i-bpp])
				}
				if prev != nil {
					up = int(prev[i])
					if i >= bpp {
						upLeft = int(prev[i-bpp])
					}
				}
				dst[i] = row[i] + byte(paethPredictor(left, up, upLeft))
			}
		default:
			return nil, false
		}
		prev = dst
	}
	return out, true
}

func paethPredictor(a, b, c int) int {
	p := a + b - c
	pa := p - a
	if pa < 0 {
		pa = -pa
	}
	pb := p - b
	if pb < 0 {
		pb = -pb
	}
	pc := p - c
	if pc < 0 {
		pc = -pc
	}
	if pa <= pb && pa <= pc {
		return a
	}
	if pb <= pc {
		return b
	}
	return c
}

func readBigEndianUint(b []byte) uint64 {
	var v uint64
	for _, x := range b {
		v = (v << 8) | uint64(x)
	}
	return v
}

func skipObjectHeader(b []byte) int {
	pos := 0
	s := skipPDFWhitespaceAndComments(b)
	pos = len(b) - len(s)
	_, rem1 := readPDFToken(b[pos:])
	rem1 = skipPDFWhitespaceAndComments(rem1)
	_, rem2 := readPDFToken(rem1)
	rem2 = skipPDFWhitespaceAndComments(rem2)
	tok3, rem3 := readPDFToken(rem2)
	if tok3 == "obj" {
		return len(b) - len(rem3)
	}
	return 0
}

func parseIndirectObjDictAndRest(raw []byte) (map[string]string, []byte, bool) {
	start := skipObjectHeader(raw)
	dict, rest := parseFirstDict(raw[start:])
	if len(dict) == 0 {
		return nil, nil, false
	}
	return dict, rest, true
}

func findStreamDataOffset(raw []byte, searchFrom int) int {
	if searchFrom < 0 {
		searchFrom = 0
	}
	if searchFrom >= len(raw) {
		return -1
	}
	idx := bytes.Index(raw[searchFrom:], []byte("stream"))
	if idx < 0 {
		return -1
	}
	pos := searchFrom + idx + len("stream")
	if pos < len(raw) && raw[pos] == '\r' {
		pos++
	}
	if pos < len(raw) && raw[pos] == '\n' {
		pos++
	}
	return pos
}

func isPDFWhitespace(c byte) bool {
	return c == 0 || c == '\t' || c == '\n' || c == '\f' || c == '\r' || c == ' '
}

func isPDFDelimiter(c byte) bool {
	switch c {
	case '(', ')', '<', '>', '[', ']', '{', '}', '/', '%':
		return true
	}
	return false
}

func skipPDFWhitespaceAndComments(b []byte) []byte {
	i := 0
	for i < len(b) {
		if isPDFWhitespace(b[i]) {
			i++
			continue
		}
		if b[i] == '%' {
			for i < len(b) && b[i] != '\n' && b[i] != '\r' {
				i++
			}
			continue
		}
		break
	}
	return b[i:]
}

func readPDFToken(b []byte) (string, []byte) {
	b = skipPDFWhitespaceAndComments(b)
	if len(b) == 0 {
		return "", nil
	}
	i := 0
	for i < len(b) && !isPDFWhitespace(b[i]) && !isPDFDelimiter(b[i]) {
		i++
	}
	if i == 0 {
		return string(b[:1]), b[1:]
	}
	return string(b[:i]), b[i:]
}

func parseFirstDict(data []byte) (map[string]string, []byte) {
	out := make(map[string]string)
	pos := bytes.Index(data, []byte("<<"))
	if pos < 0 {
		return out, data
	}
	cur := data[pos+2:]
	for len(cur) > 0 {
		cur = skipPDFWhitespaceAndComments(cur)
		if len(cur) == 0 {
			break
		}
		if bytes.HasPrefix(cur, []byte(">>")) {
			return out, cur[2:]
		}
		if cur[0] != '/' {
			// Skip unexpected token to avoid getting stuck.
			_, cur = readPDFValue(cur)
			continue
		}
		key, rem := readPDFName(cur)
		val, remAfterVal := readPDFValue(rem)
		if key != "" && val != "" {
			out[key] = val
		}
		cur = remAfterVal
	}
	return out, cur
}

func readPDFName(b []byte) (string, []byte) {
	b = skipPDFWhitespaceAndComments(b)
	if len(b) == 0 || b[0] != '/' {
		return "", b
	}
	i := 1
	for i < len(b) && !isPDFWhitespace(b[i]) && !isPDFDelimiter(b[i]) {
		i++
	}
	return string(b[1:i]), b[i:]
}

func readPDFValue(b []byte) (string, []byte) {
	b = skipPDFWhitespaceAndComments(b)
	if len(b) == 0 {
		return "", nil
	}
	switch {
	case bytes.HasPrefix(b, []byte("<<")):
		end := skipDictBytes(b)
		return strings.TrimSpace(string(b[:end])), b[end:]
	case b[0] == '[':
		end := skipArrayBytes(b)
		return strings.TrimSpace(string(b[:end])), b[end:]
	case b[0] == '(':
		end := skipLiteralString(b)
		return string(b[:end]), b[end:]
	case b[0] == '<':
		end := skipHexString(b)
		return string(b[:end]), b[end:]
	case b[0] == '/':
		i := 1
		for i < len(b) && !isPDFWhitespace(b[i]) && !isPDFDelimiter(b[i]) {
			i++
		}
		return string(b[:i]), b[i:]
	default:
		// Check if it's an indirect reference "N G R" vs scalar token.
		tok1, rem1 := readPDFToken(b)
		rem1WS := skipPDFWhitespaceAndComments(rem1)
		tok2, rem2 := readPDFToken(rem1WS)
		rem2WS := skipPDFWhitespaceAndComments(rem2)
		tok3, rem3 := readPDFToken(rem2WS)
		if tok3 == "R" && isDigits(tok1) && isDigits(tok2) {
			return tok1 + " " + tok2 + " R", rem3
		}
		return tok1, rem1
	}
}

func skipDictBytes(b []byte) int {
	depth := 0
	i := 0
	for i < len(b) {
		if b[i] == '(' {
			i += skipLiteralString(b[i:])
			continue
		}
		if b[i] == '%' {
			for i < len(b) && b[i] != '\n' && b[i] != '\r' {
				i++
			}
			continue
		}
		if i+1 < len(b) && b[i] == '<' && b[i+1] == '<' {
			depth++
			i += 2
			continue
		}
		if b[i] == '<' {
			i += skipHexString(b[i:])
			continue
		}
		if i+1 < len(b) && b[i] == '>' && b[i+1] == '>' {
			depth--
			i += 2
			if depth <= 0 {
				return i
			}
			continue
		}
		i++
	}
	return len(b)
}

func skipArrayBytes(b []byte) int {
	depth := 0
	i := 0
	for i < len(b) {
		switch b[i] {
		case '(':
			i += skipLiteralString(b[i:])
		case '%':
			for i < len(b) && b[i] != '\n' && b[i] != '\r' {
				i++
			}
		case '[':
			depth++
			i++
		case ']':
			depth--
			i++
			if depth <= 0 {
				return i
			}
		default:
			i++
		}
	}
	return len(b)
}

func skipLiteralString(b []byte) int {
	depth := 0
	i := 0
	for i < len(b) {
		if b[i] == '\\' {
			i += 2
			continue
		}
		if b[i] == '(' {
			depth++
		} else if b[i] == ')' {
			depth--
			if depth <= 0 {
				return i + 1
			}
		}
		i++
	}
	return len(b)
}

func skipHexString(b []byte) int {
	i := 1
	for i < len(b) {
		if b[i] == '>' {
			return i + 1
		}
		i++
	}
	return len(b)
}

func isDigits(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

func parseRefValue(v string) (int, bool) {
	fields := strings.Fields(v)
	if len(fields) == 3 && fields[2] == "R" {
		id, err := strconv.Atoi(fields[0])
		if err == nil && id > 0 {
			return id, true
		}
	}
	return 0, false
}

func parseRefArray(v string) []int {
	trimmed := strings.TrimSpace(v)
	trimmed = strings.TrimPrefix(trimmed, "[")
	trimmed = strings.TrimSuffix(trimmed, "]")
	fields := strings.Fields(trimmed)
	var out []int
	for i := 0; i+2 < len(fields); {
		if fields[i+2] == "R" && isDigits(fields[i]) && isDigits(fields[i+1]) {
			if id, err := strconv.Atoi(fields[i]); err == nil && id > 0 {
				out = append(out, id)
			}
			i += 3
			continue
		}
		i++
	}
	return out
}

func parseIntValue(v string) (int, bool) {
	fields := strings.Fields(v)
	if len(fields) == 0 {
		return 0, false
	}
	n, err := strconv.Atoi(fields[0])
	return n, err == nil
}

func parseInt64Value(v string) (int64, bool) {
	fields := strings.Fields(v)
	if len(fields) == 0 {
		return 0, false
	}
	n, err := strconv.ParseInt(fields[0], 10, 64)
	return n, err == nil
}

func parseIntArray(v string) []int {
	trimmed := strings.TrimSpace(v)
	trimmed = strings.TrimPrefix(trimmed, "[")
	trimmed = strings.TrimSuffix(trimmed, "]")
	return parseIntArrayFromTokens([]byte(trimmed), 0)
}

func parseIntArrayFromTokens(b []byte, limit int) []int {
	var out []int
	cur := b
	for len(cur) > 0 {
		if limit > 0 && len(out) >= limit {
			break
		}
		tok, rem := readPDFToken(cur)
		if tok == "" {
			break
		}
		if n, err := strconv.Atoi(tok); err == nil {
			out = append(out, n)
		}
		cur = rem
	}
	return out
}

func parseBoxValue(v string) ([4]float64, bool) {
	var box [4]float64
	trimmed := strings.TrimSpace(v)
	if !strings.HasPrefix(trimmed, "[") || !strings.HasSuffix(trimmed, "]") {
		return box, false
	}
	fields := strings.Fields(trimmed[1 : len(trimmed)-1])
	if len(fields) != 4 {
		return box, false
	}
	for i := 0; i < 4; i++ {
		f, err := strconv.ParseFloat(fields[i], 64)
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			return box, false
		}
		box[i] = f
	}
	return box, true
}
