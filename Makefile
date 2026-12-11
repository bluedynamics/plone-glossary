### Defensive settings for make:
#     https://tech.davis-hansson.com/p/make/
SHELL:=bash
.ONESHELL:
.SHELLFLAGS:=-eu -o pipefail -c
.SILENT:
.DELETE_ON_ERROR:
MAKEFLAGS+=--warn-undefined-variables
MAKEFLAGS+=--no-builtin-rules

CURRENT_DIR:=$(shell dirname $(realpath $(lastword $(MAKEFILE_LIST))))

# Recipe snippets for reuse

# We like colors
# From: https://coderwall.com/p/izxssa/colored-makefile-for-golang-projects
RED=`tput setaf 1`
GREEN=`tput setaf 2`
RESET=`tput sgr0`
YELLOW=`tput setaf 3`

GIT_FOLDER=$(CURRENT_DIR)/.git

# The documentation and the release. The Volto development app has its own
# Makefile in volto/, with the install, lint, the tests, and the acceptance
# tests: run `make install` and the others there.

.PHONY: help
help: ## Show this help
	@echo -e "$$(grep -hE '^\S+:.*##' $(MAKEFILE_LIST) | sed -e 's/:.*##\s*/:/' -e 's/^\(.\+\):\(.*\)/\\x1b[36m\1\\x1b[m:\2/' | column -c2 -t -s :)"

# The version to release, given on make's command line only, such as
# `make release VERSION=1.0.0-alpha.1`. A VERSION from the environment does
# not count. Without a version release-it would pick the increment itself.
# release-it tags and pushes but never publishes; the Release workflow
# stages the version on npm under the dist-tag it computes. RELEASE_OPTS
# passes further options to release-it, such as --npm.allowSameVersion when
# the version is already in package.json.
RELEASE_VERSION := $(if $(filter command line,$(origin VERSION)),$(VERSION))
RELEASE_OPTS ?=

define require_version
	if [ -z "$(RELEASE_VERSION)" ]; then
	  echo "$(RED)Give the version on make's command line: make $(1) VERSION=1.0.0-alpha.1$(RESET)" >&2
	  echo "A VERSION from the environment does not count." >&2
	  echo "Further options for release-it go in RELEASE_OPTS, such as RELEASE_OPTS=--npm.allowSameVersion when package.json already has the version." >&2
	  exit 1
	fi
endef

.PHONY: release
release: ## Tag and push a release, the Release workflow then stages it on npm, needs VERSION=<version>
	$(call require_version,release)
	pnpm release $(RELEASE_VERSION) $(RELEASE_OPTS)

.PHONY: release-dry-run
release-dry-run: ## Dry-run the release of the add-on, needs VERSION=<version>
	$(call require_version,release-dry-run)
	pnpm dry-release $(RELEASE_VERSION) $(RELEASE_OPTS)

## Documentation
# The documentation project in docs/ has its own Makefile and runs Sphinx and Vale through uv.
.PHONY: docs-html
docs-html: ## Build the documentation as HTML, a warning fails the build
	$(MAKE) -C docs --no-print-directory html

.PHONY: docs-livehtml
docs-livehtml: ## Serve the documentation on port 8050 and rebuild it on changes
	$(MAKE) -C docs --no-print-directory livehtml

.PHONY: docs-vale
docs-vale: ## Check style and spelling of the documentation with Vale
	$(MAKE) -C docs --no-print-directory vale

.PHONY: docs-linkcheckbroken
docs-linkcheckbroken: ## Check the links of the documentation, fails when a link is broken
	$(MAKE) -C docs --no-print-directory linkcheckbroken

.PHONY: docs-clean
docs-clean: ## Remove the build output of the documentation
	$(MAKE) -C docs --no-print-directory clean
