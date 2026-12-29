#!/bin/sh
# Prints the part of CHANGELOG.md about one version: .github/notes.sh 0.5.0
awk -v heading="## $1 " 'index($0 " ", heading) == 1 { found = 1; next } /^## / { found = 0 } found' "$(dirname "$0")/../CHANGELOG.md" | sed -e '/./,$!d'
