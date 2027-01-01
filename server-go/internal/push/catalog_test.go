package push

import (
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"
)

var placeholderRe = regexp.MustCompile(`\{\w+\}`)

func placeholders(s string) string {
	found := placeholderRe.FindAllString(s, -1)
	sort.Strings(found)
	return strings.Join(found, " ")
}

func TestCatalogParity(t *testing.T) {
	base := catalog[LangES]
	for lang, tr := range catalog {
		if len(tr) != len(base) {
			t.Errorf("%s has %d keys, want %d", lang, len(tr), len(base))
		}
		for key, want := range base {
			if got := placeholders(tr[key]); tr[key] == "" || got != placeholders(want) {
				t.Errorf("%s %s: placeholders %q, want %q", lang, key, got, placeholders(want))
			}
		}
	}
	for _, tipo := range TiposPush {
		if base[tipo+".title"] == "" {
			t.Errorf("type %s missing in the catalog", tipo)
		}
	}
}

// The frontend locales and the server languages must be the same set.
func TestCatalogMatchesFrontendLocales(t *testing.T) {
	entries, err := os.ReadDir("../../../app/src/i18n/locales")
	if err != nil {
		t.Skip("frontend sources not available")
	}
	n := 0
	for _, e := range entries {
		if e.IsDir() {
			n++
			if !IsSupportedLang(e.Name()) {
				t.Errorf("frontend locale %s has no push catalog", e.Name())
			}
		}
	}
	if n != len(catalog) {
		t.Errorf("frontend has %d locales, push catalog %d", n, len(catalog))
	}
}

func TestRender(t *testing.T) {
	for _, c := range []struct {
		lang Lang
		tipo string
		d    Datos
		want string
	}{
		{LangES, "vencimiento", Datos{"vencidas": 1, "hoy": 2}, "1 de días anteriores · 2 vence hoy"},
		{LangES, "vencimiento", Datos{"vencidas": 3}, "3 de días anteriores"},
		{LangEN, "vencimiento", Datos{}, "No pending tasks"},
		{LangES, "pago_requerido", Datos{"usuario": "ana", "titulo": "Luz", "importe": 1205}, "ana te pide tu parte de «Luz» (12,05 € en total)"},
		{"de", "tarea_movida", Datos{"usuario": "ana", "titulo": "X", "columna": "encurso"}, "ana hat „X“ nach In Arbeit verschoben"},
		{"xx", "resumen", Datos{"total": 4}, "4 cambios mientras estabas en horas de silencio"},
	} {
		if _, got := render(c.lang, c.tipo, c.d); got != c.want {
			t.Errorf("%s/%s = %q, want %q", c.lang, c.tipo, got, c.want)
		}
	}
}
