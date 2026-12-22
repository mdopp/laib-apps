package main

import (
	"crypto/subtle"
	"net/http"
	"net/url"
	"strings"
)

// zugang is who may ask a route, checked before its handler in the one place that mounts it (handler).
type zugang string

const (
	person zugang = "person" // signed in: only with the secret laib's route adds; a change only from the Rundgang's own page
	admin  zugang = "admin"  // the same, and in `admins`
	intern zugang = "intern" // Homes with its key, on the box, never through the login
	offen  zugang = "offen"  // everyone
)

type route struct {
	muster string
	zugang zugang
	h      http.HandlerFunc
}

// bewacht is r's handler behind the guard of its class; none for a route without one
func bewacht(r route, secret, homesToken string) http.HandlerFunc {
	switch r.zugang {
	case offen:
		return r.h
	case intern:
		return nurHomes(homesToken, r.h)
	case person, admin:
		return func(w http.ResponseWriter, q *http.Request) {
			h := w.Header()
			h.Set("Content-Security-Policy", "frame-ancestors 'self'")
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Referrer-Policy", "same-origin")
			switch {
			case secret == "" || subtle.ConstantTimeCompare([]byte(q.Header.Get(proxyHeader)), []byte(secret)) != 1:
				http.Error(w, "Nur über die Anmeldung der Box.", http.StatusForbidden)
			case q.Method != http.MethodGet && q.Method != http.MethodHead && !eigeneSeite(q):
				satzAntwort(w, http.StatusForbidden, "Das geht nur auf der Seite des Rundgangs. Lade sie neu und versuch es noch einmal.")
			case r.zugang == admin && !istAdmin(q):
				satzAntwort(w, http.StatusForbidden, "Das Haus einrichten dürfen nur Admins.")
			default:
				r.h(w, q)
			}
		}
	}
	return http.NotFound
}

// eigeneSeite: the browser sent r from this very origin (Sec-Fetch-Site or, from an older one, the Origin)
func eigeneSeite(r *http.Request) bool {
	if s := r.Header.Get("Sec-Fetch-Site"); s != "" {
		return s == "same-origin"
	}
	u, err := url.Parse(r.Header.Get("Origin"))
	return err == nil && u.Host != "" && u.Host == r.Host
}

// istAdmin: the box's login says the person is in `admins`
func istAdmin(r *http.Request) bool {
	for _, g := range strings.Split(r.Header.Get("Remote-Groups"), ",") {
		if strings.TrimSpace(g) == "admins" {
			return true
		}
	}
	return false
}
