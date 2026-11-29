package reader

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// NaturalLess compares two strings using numeric-aware Unicode natural ordering
// (e.g., "ch2" < "ch10", "001.webp" < "002.webp", Persian/Arabic and ASCII digits).
func NaturalLess(a, b string) bool {
	if a == b {
		return false
	}

	ia, ib := 0, 0
	leadingZeroTie := 0 // -1 if a < b on leading zero count, +1 if a > b
	caseTie := 0        // -1 if a < b on original rune case, +1 if a > b

	for ia < len(a) && ib < len(b) {
		ra, wa := utf8.DecodeRuneInString(a[ia:])
		rb, wb := utf8.DecodeRuneInString(b[ib:])

		da, okA := digitValue(ra)
		db, okB := digitValue(rb)

		if okA && okB {
			// Scan full numeric runs without allocating or overflowing uint64.
			endA, nzStartA, leadZeroA := scanNumberRun(a, ia)
			endB, nzStartB, leadZeroB := scanNumberRun(b, ib)

			sigLenA := runeCountInSpan(a[nzStartA:endA])
			sigLenB := runeCountInSpan(b[nzStartB:endB])

			if sigLenA != sigLenB {
				return sigLenA < sigLenB
			}

			// Same number of significant digits: compare digit-by-digit.
			pa, pb := nzStartA, nzStartB
			for pa < endA && pb < endB {
				dra, dwa := utf8.DecodeRuneInString(a[pa:])
				drb, dwb := utf8.DecodeRuneInString(b[pb:])
				va, _ := digitValue(dra)
				vb, _ := digitValue(drb)
				if va != vb {
					return va < vb
				}
				if caseTie == 0 && dra != drb {
					if dra < drb {
						caseTie = -1
					} else {
						caseTie = 1
					}
				}
				pa += dwa
				pb += dwb
			}

			if leadingZeroTie == 0 && leadZeroA != leadZeroB {
				if leadZeroA < leadZeroB {
					leadingZeroTie = -1
				} else {
					leadingZeroTie = 1
				}
			}

			ia = endA
			ib = endB
			continue
		}

		// Suppress unused variable warning in non-digit branch.
		_ = da
		_ = db

		la := unicode.ToLower(ra)
		lb := unicode.ToLower(rb)
		if la != lb {
			return la < lb
		}
		if caseTie == 0 && ra != rb {
			if ra < rb {
				caseTie = -1
			} else {
				caseTie = 1
			}
		}

		ia += wa
		ib += wb
	}

	if ia < len(a) || ib < len(b) {
		return ia == len(a)
	}
	if leadingZeroTie != 0 {
		return leadingZeroTie < 0
	}
	if caseTie != 0 {
		return caseTie < 0
	}
	return a < b
}

// NaturalPathLess compares two file or archive paths segment-by-segment using NaturalLess.
func NaturalPathLess(a, b string) bool {
	na := strings.ReplaceAll(a, "\\", "/")
	nb := strings.ReplaceAll(b, "\\", "/")
	if na == nb {
		return false
	}

	segsA := strings.Split(na, "/")
	segsB := strings.Split(nb, "/")

	limit := len(segsA)
	if len(segsB) < limit {
		limit = len(segsB)
	}

	for i := 0; i < limit; i++ {
		if segsA[i] == segsB[i] {
			continue
		}
		if NaturalLess(segsA[i], segsB[i]) {
			return true
		}
		if NaturalLess(segsB[i], segsA[i]) {
			return false
		}
	}

	if len(segsA) != len(segsB) {
		return len(segsA) < len(segsB)
	}
	return na < nb
}

func digitValue(r rune) (int, bool) {
	switch {
	case r >= '0' && r <= '9':
		return int(r - '0'), true
	case r >= '\u06F0' && r <= '\u06F9': // Extended Arabic-Indic / Persian digits ۰-۹
		return int(r - '\u06F0'), true
	case r >= '\u0660' && r <= '\u0669': // Arabic-Indic digits ٠-٩
		return int(r - '\u0660'), true
	default:
		return 0, false
	}
}

func scanNumberRun(s string, start int) (end int, nzStart int, leadZeros int) {
	pos := start
	inLead := true
	nzStart = start

	for pos < len(s) {
		r, w := utf8.DecodeRuneInString(s[pos:])
		v, ok := digitValue(r)
		if !ok {
			break
		}
		if inLead {
			if v == 0 {
				leadZeros++
				nzStart = pos + w
			} else {
				inLead = false
			}
		}
		pos += w
	}

	if inLead {
		nzStart = pos
	}
	return pos, nzStart, leadZeros
}

func runeCountInSpan(s string) int {
	return utf8.RuneCountInString(s)
}
