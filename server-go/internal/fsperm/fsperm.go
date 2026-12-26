// Package fsperm tightens the permissions of the data directory.
//
// The server creates everything with 0700/0600, but installations created by
// earlier versions have 0755 directories and 0644 files, which lets any other
// local user read the database (password hashes, live sessions, CSRF tokens
// and push keys), the backups and the attachments. Issue #390.
//
// Tighten is a one-time self-heal run at startup: it removes group and other
// permissions from the data directory and everything below it. It never adds
// permissions, so a stricter setup chosen by the operator is left alone.
package fsperm

import (
	"io/fs"
	"os"
	"path/filepath"
)

// looseBits are the group/other permissions that must not be present.
const looseBits fs.FileMode = 0o077

// Tighten removes group and other permissions from dir and its contents.
// It returns how many paths it had to change. Errors on individual paths are
// collected rather than aborting the walk: a data directory that cannot be
// fully tightened is still better than a server that refuses to start.
func Tighten(dir string) (changed int, firstErr error) {
	walkErr := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return nil
		}
		// Symlinks are not followed and not chmod'ed: the target may live
		// outside the data directory and is not ours to touch.
		if d.Type()&fs.ModeSymlink != 0 {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return nil
		}
		mode := info.Mode().Perm()
		if mode&looseBits == 0 {
			return nil
		}
		if err := os.Chmod(path, mode&^looseBits); err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return nil
		}
		changed++
		return nil
	})
	if walkErr != nil && firstErr == nil {
		firstErr = walkErr
	}
	return changed, firstErr
}
