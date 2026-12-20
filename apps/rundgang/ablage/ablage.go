// Package ablage is how the Rundgang keeps its own small files beside the plan (roboterkarte.json, erkennen.json):
// replaced whole or not at all.
package ablage

import (
	"os"
	"path/filepath"
)

// Ersetzen writes b beside pfad and renames it over, so a reader never sees half of it.
func Ersetzen(pfad string, b []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(pfad), ".neu-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(b); err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), pfad)
}
