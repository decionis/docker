// Package canonicaljson reproduces, byte for byte, the canonical JSON the
// Decionis control plane hashes and signs for Decision Dossier artifacts, in
// both profiles of Decision Dossier v1 §4:
//
//   - DECIONIS_SORTED_JSON_V1 (the default): rebuild every object with its keys
//     sorted, then JSON.stringify. Because an ECMAScript object enumerates
//     array-index keys ("0" … "4294967294") first, in numeric order, those keys
//     come first; the rest follow in UTF-16 code-unit order. A member named
//     __proto__ is refused (PROTO_MEMBER): rebuilding by assignment would drop it.
//   - RFC8785/JCS (execution-binding artifacts): every key in UTF-16 code-unit
//     order. __proto__ is an ordinary key; a lone surrogate is refused
//     (LONE_SURROGATE).
//
// Both write numbers as ECMAScript Number::toString does (1.0 → 1, 1e21 →
// 1e+21, -0 → 0) and refuse a literal outside the binary64 range
// (NON_FINITE_NUMBER), and both escape strings as JSON.stringify does.
//
// encoding/json cannot be used to read the documents: it replaces a lone
// surrogate escape with U+FFFD, which changes the signed bytes. Decode is a
// small RFC 8259 parser that keeps number literals verbatim (json.Number) and
// stores a lone surrogate as its three-byte generalized UTF-8 (WTF-8) form, so
// the writer can escape it the way JSON.stringify does.
//
// The conformance corpus in decionis/agent-safe-pipeline
// (conformance/dossier/canonicalization.json) is the test oracle.
package canonicaljson

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

// Profile names a canonicalization profile from Decision Dossier v1 §4.
type Profile string

const (
	// SortedJSONV1 is the legacy default profile.
	SortedJSONV1 Profile = "DECIONIS_SORTED_JSON_V1"
	// JCS is RFC 8785, used by execution-binding artifacts.
	JCS Profile = "RFC8785/JCS"
)

// Refusal codes: inputs with no canonical form under a profile.
const (
	RefusedProtoMember   = "PROTO_MEMBER"
	RefusedNonFinite     = "NON_FINITE_NUMBER"
	RefusedLoneSurrogate = "LONE_SURROGATE"
)

// RefusedError reports a document that has no canonical form under a profile,
// with the JSON Pointer of the value that caused it.
type RefusedError struct {
	Code    string
	Pointer string
}

func (e *RefusedError) Error() string {
	at := e.Pointer
	if at == "" {
		at = "/"
	}
	return fmt.Sprintf("%s at %s", e.Code, at)
}

// maxDepth bounds nesting so a hostile document cannot exhaust the stack.
const maxDepth = 512

// Decode parses raw JSON into the only value shapes Stringify accepts:
// map[string]any, []any, string, json.Number, bool and nil. Number literals
// are kept verbatim; a lone surrogate escape is kept (as WTF-8) instead of
// being replaced.
func Decode(raw []byte) (any, error) {
	p := parser{data: raw}
	p.skipSpace()
	value, err := p.value(0)
	if err != nil {
		return nil, err
	}
	p.skipSpace()
	if p.pos != len(p.data) {
		return nil, p.fail("trailing data after JSON value")
	}
	return value, nil
}

// Stringify renders a decoded value under the legacy profile.
func Stringify(value any) (string, error) {
	return StringifyProfile(value, SortedJSONV1)
}

// StringifyProfile renders a decoded value (from Decode) under a profile. An
// input with no canonical form returns a *RefusedError; any other type is an
// error rather than a guess, since canonical bytes must never be approximate.
func StringifyProfile(value any, profile Profile) (string, error) {
	if profile != SortedJSONV1 && profile != JCS {
		return "", fmt.Errorf("canonicaljson: unknown profile %q", profile)
	}
	var builder strings.Builder
	if err := write(&builder, value, profile, ""); err != nil {
		return "", err
	}
	return builder.String(), nil
}

// IsRefused reports whether err is a canonicalization refusal, and its code.
func IsRefused(err error) (string, bool) {
	var refused *RefusedError
	if errors.As(err, &refused) {
		return refused.Code, true
	}
	return "", false
}

func write(builder *strings.Builder, value any, profile Profile, pointer string) error {
	switch typed := value.(type) {
	case nil:
		builder.WriteString("null")
	case bool:
		if typed {
			builder.WriteString("true")
		} else {
			builder.WriteString("false")
		}
	case json.Number:
		text, err := formatNumber(string(typed))
		if err != nil {
			return &RefusedError{Code: RefusedNonFinite, Pointer: pointer}
		}
		builder.WriteString(text)
	case string:
		if err := writeString(builder, typed, profile); err != nil {
			return &RefusedError{Code: RefusedLoneSurrogate, Pointer: pointer}
		}
	case []any:
		builder.WriteByte('[')
		for i, item := range typed {
			if i > 0 {
				builder.WriteByte(',')
			}
			if err := write(builder, item, profile, pointer+"/"+strconv.Itoa(i)); err != nil {
				return err
			}
		}
		builder.WriteByte(']')
	case map[string]any:
		keys := orderedKeys(typed, profile)
		builder.WriteByte('{')
		for i, key := range keys {
			memberPointer := pointer + "/" + pointerToken(key)
			if profile == SortedJSONV1 && key == "__proto__" {
				return &RefusedError{Code: RefusedProtoMember, Pointer: memberPointer}
			}
			if i > 0 {
				builder.WriteByte(',')
			}
			if err := writeString(builder, key, profile); err != nil {
				return &RefusedError{Code: RefusedLoneSurrogate, Pointer: memberPointer}
			}
			builder.WriteByte(':')
			if err := write(builder, typed[key], profile, memberPointer); err != nil {
				return err
			}
		}
		builder.WriteByte('}')
	default:
		return fmt.Errorf("canonicaljson: unsupported type %T (decode with canonicaljson.Decode)", value)
	}
	return nil
}

func pointerToken(key string) string {
	return strings.ReplaceAll(strings.ReplaceAll(key, "~", "~0"), "/", "~1")
}

// orderedKeys returns the keys in the order the profile writes them.
func orderedKeys(record map[string]any, profile Profile) []string {
	keys := make([]string, 0, len(record))
	for key := range record {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool { return lessUTF16(keys[i], keys[j]) })
	if profile == JCS {
		return keys
	}
	// An ECMAScript object enumerates array-index keys first, in numeric
	// order, then the others in insertion order (here: sorted order).
	var indices, others []string
	for _, key := range keys {
		if _, ok := arrayIndex(key); ok {
			indices = append(indices, key)
		} else {
			others = append(others, key)
		}
	}
	sort.Slice(indices, func(i, j int) bool {
		a, _ := arrayIndex(indices[i])
		b, _ := arrayIndex(indices[j])
		return a < b
	})
	return append(indices, others...)
}

// arrayIndex reports whether key is an ECMAScript array index: the canonical
// decimal form of an integer from 0 to 2^32 - 2.
func arrayIndex(key string) (uint64, bool) {
	if key == "" || len(key) > 10 || (len(key) > 1 && key[0] == '0') {
		return 0, false
	}
	var value uint64
	for i := 0; i < len(key); i++ {
		c := key[i]
		if c < '0' || c > '9' {
			return 0, false
		}
		value = value*10 + uint64(c-'0')
	}
	if value > math.MaxUint32-1 {
		return 0, false
	}
	return value, true
}

// lessUTF16 compares two strings by UTF-16 code units, as Array.prototype.sort
// and RFC 8785 do. Lone surrogates (stored as WTF-8) compare as themselves.
func lessUTF16(a, b string) bool {
	ua, ub := codeUnits(a), codeUnits(b)
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			return ua[i] < ub[i]
		}
	}
	return len(ua) < len(ub)
}

func codeUnits(s string) []uint16 {
	units := make([]uint16, 0, len(s))
	for i := 0; i < len(s); {
		r, size := decodeWTF8(s[i:])
		i += size
		if r >= 0x10000 {
			hi, lo := utf16.EncodeRune(r)
			units = append(units, uint16(hi), uint16(lo))
		} else {
			units = append(units, uint16(r))
		}
	}
	return units
}

// decodeWTF8 decodes one code point, including a lone surrogate encoded as
// ED A0..BF xx. Invalid bytes decode as U+FFFD.
func decodeWTF8(s string) (rune, int) {
	if len(s) >= 3 && s[0] == 0xED && s[1] >= 0xA0 && s[1] <= 0xBF && s[2] >= 0x80 && s[2] <= 0xBF {
		return rune(0xD000) | rune(s[1]&0x3F)<<6 | rune(s[2]&0x3F), 3
	}
	return utf8.DecodeRuneInString(s)
}

func isSurrogate(r rune) bool { return r >= 0xD800 && r <= 0xDFFF }

const hexDigits = "0123456789abcdef"

// writeString implements ECMAScript QuoteJSONString (well-formed
// JSON.stringify): a lone surrogate is escaped as \udxxx, or refused under JCS.
func writeString(builder *strings.Builder, value string, profile Profile) error {
	builder.WriteByte('"')
	for i := 0; i < len(value); {
		r, size := decodeWTF8(value[i:])
		i += size
		switch {
		case r == '"':
			builder.WriteString(`\"`)
		case r == '\\':
			builder.WriteString(`\\`)
		case r == '\b':
			builder.WriteString(`\b`)
		case r == '\f':
			builder.WriteString(`\f`)
		case r == '\n':
			builder.WriteString(`\n`)
		case r == '\r':
			builder.WriteString(`\r`)
		case r == '\t':
			builder.WriteString(`\t`)
		case r < 0x20 || isSurrogate(r):
			if isSurrogate(r) && profile == JCS {
				return errors.New("lone surrogate")
			}
			builder.WriteString(`\u`)
			builder.WriteByte(hexDigits[(r>>12)&0xf])
			builder.WriteByte(hexDigits[(r>>8)&0xf])
			builder.WriteByte(hexDigits[(r>>4)&0xf])
			builder.WriteByte(hexDigits[r&0xf])
		default:
			builder.WriteRune(r)
		}
	}
	builder.WriteByte('"')
	return nil
}

// formatNumber parses a JSON number literal as binary64 and writes it as
// ECMAScript Number::toString (ECMA-262 §6.1.6.1.20) does. A literal outside
// the binary64 range is an error: it would parse to an infinity.
func formatNumber(literal string) (string, error) {
	value, err := strconv.ParseFloat(literal, 64)
	if math.IsInf(value, 0) || math.IsNaN(value) {
		return "", errors.New("non-finite number")
	}
	if err != nil {
		var numErr *strconv.NumError
		if !errors.As(err, &numErr) || numErr.Err != strconv.ErrRange {
			return "", err
		}
	}
	if value == 0 {
		return "0", nil
	}
	if value < 0 {
		positive, err := formatNumber(strconv.FormatFloat(-value, 'g', -1, 64))
		return "-" + positive, err
	}
	// The shortest digits that round-trip, and the decimal exponent n with
	// value = 0.digits × 10^n, as the specification states them.
	scientific := strconv.FormatFloat(value, 'e', -1, 64)
	mantissa, exponentText, _ := strings.Cut(scientific, "e")
	digits := strings.Replace(mantissa, ".", "", 1)
	exponent, _ := strconv.Atoi(exponentText)
	k, n := len(digits), exponent+1
	switch {
	case k <= n && n <= 21:
		return digits + strings.Repeat("0", n-k), nil
	case 0 < n && n <= 21:
		return digits[:n] + "." + digits[n:], nil
	case -6 < n && n <= 0:
		return "0." + strings.Repeat("0", -n) + digits, nil
	}
	sign := "+"
	if n-1 < 0 {
		sign = "-"
	}
	magnitude := strconv.Itoa(abs(n - 1))
	if k == 1 {
		return digits + "e" + sign + magnitude, nil
	}
	return digits[:1] + "." + digits[1:] + "e" + sign + magnitude, nil
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

// parser is a small RFC 8259 reader; see Decode.
type parser struct {
	data []byte
	pos  int
}

func (p *parser) fail(message string) error {
	return fmt.Errorf("canonicaljson: decode: %s at offset %d", message, p.pos)
}

func (p *parser) skipSpace() {
	for p.pos < len(p.data) {
		switch p.data[p.pos] {
		case ' ', '\t', '\n', '\r':
			p.pos++
		default:
			return
		}
	}
}

func (p *parser) value(depth int) (any, error) {
	if depth > maxDepth {
		return nil, p.fail("nesting too deep")
	}
	if p.pos >= len(p.data) {
		return nil, p.fail("unexpected end of input")
	}
	switch c := p.data[p.pos]; {
	case c == '{':
		return p.object(depth)
	case c == '[':
		return p.array(depth)
	case c == '"':
		return p.string()
	case c == 't':
		return true, p.literal("true")
	case c == 'f':
		return false, p.literal("false")
	case c == 'n':
		return nil, p.literal("null")
	case c == '-' || (c >= '0' && c <= '9'):
		return p.number()
	default:
		return nil, p.fail(fmt.Sprintf("unexpected character %q", c))
	}
}

func (p *parser) literal(word string) error {
	if p.pos+len(word) > len(p.data) || string(p.data[p.pos:p.pos+len(word)]) != word {
		return p.fail("invalid literal")
	}
	p.pos += len(word)
	return nil
}

func (p *parser) object(depth int) (any, error) {
	p.pos++ // {
	record := map[string]any{}
	p.skipSpace()
	if p.pos < len(p.data) && p.data[p.pos] == '}' {
		p.pos++
		return record, nil
	}
	for {
		p.skipSpace()
		if p.pos >= len(p.data) || p.data[p.pos] != '"' {
			return nil, p.fail("expected object key")
		}
		key, err := p.string()
		if err != nil {
			return nil, err
		}
		p.skipSpace()
		if p.pos >= len(p.data) || p.data[p.pos] != ':' {
			return nil, p.fail("expected ':'")
		}
		p.pos++
		p.skipSpace()
		member, err := p.value(depth + 1)
		if err != nil {
			return nil, err
		}
		record[key.(string)] = member // a repeated key keeps the last value, as JSON.parse does
		p.skipSpace()
		if p.pos >= len(p.data) {
			return nil, p.fail("unterminated object")
		}
		if p.data[p.pos] == ',' {
			p.pos++
			continue
		}
		if p.data[p.pos] == '}' {
			p.pos++
			return record, nil
		}
		return nil, p.fail("expected ',' or '}'")
	}
}

func (p *parser) array(depth int) (any, error) {
	p.pos++ // [
	items := []any{}
	p.skipSpace()
	if p.pos < len(p.data) && p.data[p.pos] == ']' {
		p.pos++
		return items, nil
	}
	for {
		p.skipSpace()
		item, err := p.value(depth + 1)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
		p.skipSpace()
		if p.pos >= len(p.data) {
			return nil, p.fail("unterminated array")
		}
		if p.data[p.pos] == ',' {
			p.pos++
			continue
		}
		if p.data[p.pos] == ']' {
			p.pos++
			return items, nil
		}
		return nil, p.fail("expected ',' or ']'")
	}
}

func (p *parser) number() (any, error) {
	start := p.pos
	if p.data[p.pos] == '-' {
		p.pos++
	}
	if p.pos >= len(p.data) {
		return nil, p.fail("invalid number")
	}
	if p.data[p.pos] == '0' {
		p.pos++
	} else if p.data[p.pos] >= '1' && p.data[p.pos] <= '9' {
		p.digits()
	} else {
		return nil, p.fail("invalid number")
	}
	if p.pos < len(p.data) && p.data[p.pos] == '.' {
		p.pos++
		if p.digits() == 0 {
			return nil, p.fail("invalid number fraction")
		}
	}
	if p.pos < len(p.data) && (p.data[p.pos] == 'e' || p.data[p.pos] == 'E') {
		p.pos++
		if p.pos < len(p.data) && (p.data[p.pos] == '+' || p.data[p.pos] == '-') {
			p.pos++
		}
		if p.digits() == 0 {
			return nil, p.fail("invalid number exponent")
		}
	}
	return json.Number(p.data[start:p.pos]), nil
}

func (p *parser) digits() int {
	start := p.pos
	for p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '9' {
		p.pos++
	}
	return p.pos - start
}

func (p *parser) string() (any, error) {
	p.pos++ // opening quote
	var builder strings.Builder
	for {
		if p.pos >= len(p.data) {
			return nil, p.fail("unterminated string")
		}
		c := p.data[p.pos]
		switch {
		case c == '"':
			p.pos++
			return builder.String(), nil
		case c == '\\':
			if err := p.escape(&builder); err != nil {
				return nil, err
			}
		case c < 0x20:
			return nil, p.fail("control character in string")
		case c < utf8.RuneSelf:
			builder.WriteByte(c)
			p.pos++
		default:
			r, size := utf8.DecodeRune(p.data[p.pos:])
			builder.WriteRune(r) // invalid UTF-8 becomes U+FFFD, as a UTF-8 decoder would
			p.pos += size
		}
	}
}

func (p *parser) escape(builder *strings.Builder) error {
	p.pos++ // backslash
	if p.pos >= len(p.data) {
		return p.fail("unterminated escape")
	}
	c := p.data[p.pos]
	p.pos++
	switch c {
	case '"', '\\', '/':
		builder.WriteByte(c)
	case 'b':
		builder.WriteByte('\b')
	case 'f':
		builder.WriteByte('\f')
	case 'n':
		builder.WriteByte('\n')
	case 'r':
		builder.WriteByte('\r')
	case 't':
		builder.WriteByte('\t')
	case 'u':
		unit, err := p.hex4()
		if err != nil {
			return err
		}
		if unit >= 0xD800 && unit <= 0xDBFF && p.pos+6 <= len(p.data) && p.data[p.pos] == '\\' && p.data[p.pos+1] == 'u' {
			saved := p.pos
			p.pos += 2
			low, err := p.hex4()
			if err == nil && low >= 0xDC00 && low <= 0xDFFF {
				builder.WriteRune(utf16.DecodeRune(unit, low))
				return nil
			}
			p.pos = saved
		}
		if isSurrogate(unit) {
			// Keep the lone surrogate as WTF-8 so the writer can escape or refuse it.
			builder.WriteByte(0xED)
			builder.WriteByte(byte(0xA0 | (unit>>6)&0x1F))
			builder.WriteByte(byte(0x80 | unit&0x3F))
			return nil
		}
		builder.WriteRune(unit)
	default:
		return p.fail(fmt.Sprintf("invalid escape \\%c", c))
	}
	return nil
}

func (p *parser) hex4() (rune, error) {
	if p.pos+4 > len(p.data) {
		return 0, p.fail("short unicode escape")
	}
	value, err := strconv.ParseUint(string(p.data[p.pos:p.pos+4]), 16, 32)
	if err != nil {
		return 0, p.fail("invalid unicode escape")
	}
	p.pos += 4
	return rune(value), nil
}
