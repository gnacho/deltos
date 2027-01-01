package push

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

// Lang is a push payload language (server-side i18n).
type Lang string

const (
	LangES Lang = "es"
	LangEN Lang = "en"
)

// catalog.json holds the final text of every notification per language: the
// service worker does not translate. Adding a language here also enables it in
// the API validation (IsSupportedLang) and must match app/src/i18n/locales.
//
//go:embed catalog.json
var catalogJSON []byte

var catalog = func() map[Lang]map[string]string {
	var m map[Lang]map[string]string
	if err := json.Unmarshal(catalogJSON, &m); err != nil {
		panic("push: invalid catalog.json: " + err.Error())
	}
	return m
}()

// IsSupportedLang reports whether the app ships in lang ('auto' is not one).
func IsSupportedLang(lang string) bool {
	_, ok := catalog[Lang(lang)]
	return ok
}

func fill(tpl string, pairs ...string) string {
	return strings.NewReplacer(pairs...).Replace(tpl)
}

// render composes the title and body of a notification. Unknown languages fall
// back to es and unknown types to the generic summary.
func render(lang Lang, tipo string, d Datos) (title, body string) {
	tr, ok := catalog[lang]
	if !ok {
		tr = catalog[LangES]
	}
	if _, ok := tr[tipo+".title"]; !ok {
		tipo = "resumen"
	}
	title = tr[tipo+".title"]
	if tipo == "vencimiento" {
		return title, renderDue(tr, d)
	}
	column := strField(d, "columna")
	if v, ok := tr["column."+column]; ok {
		column = v
	}
	cents := intField(d, "importe")
	return title, fill(tr[tipo+".body"],
		"{user}", strField(d, "usuario"),
		"{title}", strField(d, "titulo"),
		"{column}", column,
		"{amount}", fill(tr["money"], "{int}", strconv.Itoa(cents/100), "{dec}", fmt.Sprintf("%02d", cents%100)),
		"{n}", strconv.Itoa(intField(d, "total")))
}

func renderDue(tr map[string]string, d Datos) string {
	var parts []string
	add := func(key string, n int) {
		if n > 0 {
			parts = append(parts, fill(tr[key], "{n}", strconv.Itoa(n)))
		}
	}
	overdue := intField(d, "vencidas")
	if overdue == 1 {
		add("vencimiento.overdue_one", overdue)
	} else {
		add("vencimiento.overdue", overdue)
	}
	add("vencimiento.today", intField(d, "hoy"))
	add("vencimiento.soon", intField(d, "pronto"))
	if len(parts) == 0 {
		return tr["vencimiento.none"]
	}
	return strings.Join(parts, " · ")
}
