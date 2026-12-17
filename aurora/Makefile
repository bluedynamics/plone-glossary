### Defensive settings for make:
#     https://tech.davis-hansson.com/p/make/
SHELL:=bash
.ONESHELL:
.SHELLFLAGS:=-eu -o pipefail -c
.SILENT:
.DELETE_ON_ERROR:
MAKEFLAGS+=--warn-undefined-variables
MAKEFLAGS+=--no-builtin-rules

# The Plone Aurora development app. Its folder is CURRENT_DIR; the
# repository's root, with the packages, the Cypress specs, and the scripts,
# is one level up.
CURRENT_DIR:=$(shell dirname $(realpath $(lastword $(MAKEFILE_LIST))))
REPOSITORY_DIR:=$(abspath $(CURRENT_DIR)/..)

# Recipe snippets for reuse

# We like colors
# From: https://coderwall.com/p/izxssa/colored-makefile-for-golang-projects
RED=`tput setaf 1`
GREEN=`tput setaf 2`
RESET=`tput sgr0`
YELLOW=`tput setaf 3`

API_PATH ?= http://127.0.0.1:55001/plone
# The secret that signs Aurora's login cookie in the acceptance frontend.
# Without one, Aurora signs with a default and warns.
ACCEPTANCE_COOKIE_SECRET ?= plone-glossary-acceptance

# The included file has targets, so name the default one.
.DEFAULT_GOAL:=help
include $(REPOSITORY_DIR)/acceptance-backend.mk

ACCEPTANCE_CACHING_SPECS=$(REPOSITORY_DIR)/cypress/aurora/{edit-terms,session}.cy.js
# Cypress browser and specs, for example, in this folder,
# make ci-acceptance-test ACCEPTANCE_BROWSER=firefox ACCEPTANCE_SPECS=$(realpath ../cypress/aurora/content.cy.js)
ACCEPTANCE_BROWSER ?= electron
ACCEPTANCE_SPECS ?= $(REPOSITORY_DIR)/cypress/aurora/**/*.cy.{js,jsx,ts,tsx}
# Set by ci-acceptance-test-caching: the backend caches the glossary terms.
ACCEPTANCE_CACHING ?=
# Arguments of the consumer check, for example, make consumer-check CONSUMER_CHECK_ARGS=--keep
CONSUMER_CHECK_ARGS ?=

.PHONY: help
help: ## Show this help
	@echo -e "$$(grep -hE '^\S+:.*##' $(MAKEFILE_LIST) | sed -e 's/:.*##\s*/:/' -e 's/^\(.\+\):\(.*\)/\\x1b[36m\1\\x1b[m:\2/' | column -c2 -t -s :)"

# Dev Helpers

.PHONY: clean
clean: ## Clean environment
	@echo "$(RED)==> Cleaning the installation and the generated files$(RESET)"
	rm -rf node_modules .plone .react-router build public/locales
	rm -f ../cypress/node_modules

.PHONY: install
install: ## Install the app, the core package, and the adapter
	@echo "$(GREEN)Install$(RESET)"
	pnpm install
	# pnpm runs no install script of a dependency, Cypress's download of its
	# binary included, so it is fetched here. It is cached in the user's
	# folder, once per version.
	pnpm exec cypress install
	# The Cypress specs and support files in ../cypress import cypress-axe
	# and Testing Library. Cypress bundles them with webpack, which looks
	# for node_modules only in the folders above the importing file, so
	# ../cypress/node_modules links to this app's.
	ln -sfn ../aurora/node_modules ../cypress/node_modules

.PHONY: start
start: ## Start the development server on port 3000
	pnpm start

.PHONY: build
build: ## Build the app for production
	pnpm build

.PHONY: format
format: ## Format the codebase
	pnpm prettier:fix

.PHONY: i18n
i18n: ## Generate the adapter's translations from the Volto adapter's po files
	node $(REPOSITORY_DIR)/scripts/aurora-locales.mjs

.PHONY: lint
lint: ## Check the formatting, the generated translations, and the types
	pnpm prettier
	node $(REPOSITORY_DIR)/scripts/aurora-locales.mjs --check
	pnpm typecheck

.PHONY: test
test: ## Run unit tests
	pnpm test

.PHONY: ci-test
ci-test: ## Run unit tests in CI: the core's under React 19, then the adapter's
	CI=1 pnpm run test:ci

.PHONY: consumer-check
consumer-check: ## Build a project that installs the adapter and the core from tarballs (by hand, takes minutes, needs the network)
	node $(REPOSITORY_DIR)/scripts/aurora-consumer-check.mjs $(CONSUMER_CHECK_ARGS)

## Acceptance
.PHONY: acceptance-frontend-dev-start
acceptance-frontend-dev-start: ## Start acceptance frontend in development mode
	PLONE_API_PATH=$(API_PATH) COOKIE_SECRET=$(ACCEPTANCE_COOKIE_SECRET) pnpm start

.PHONY: acceptance-frontend-prod-start
acceptance-frontend-prod-start: ## Start acceptance frontend in production mode
	pnpm build
	PLONE_API_PATH=$(API_PATH) COOKIE_SECRET=$(ACCEPTANCE_COOKIE_SECRET) pnpm start:prod

.PHONY: ci-acceptance-test-caching
ci-acceptance-test-caching: ## Run the cypress specs for cached terms against the caching backend
	$(MAKE) ci-acceptance-test ACCEPTANCE_SPECS='$(ACCEPTANCE_CACHING_SPECS)' ACCEPTANCE_CACHING=1

.PHONY: acceptance-test
acceptance-test: ## Start Cypress in interactive mode
	pnpm exec cypress open --config-file $(REPOSITORY_DIR)/cypress.config.js --config specPattern='$(ACCEPTANCE_SPECS)',retries=0 --expose API_PATH="$(API_PATH)",GLOSSARY_CACHING="$(ACCEPTANCE_CACHING)"

.PHONY: ci-acceptance-test
ci-acceptance-test: ## Run cypress tests in headless mode for CI
	pnpm exec cypress run --browser $(ACCEPTANCE_BROWSER) --config-file $(REPOSITORY_DIR)/cypress.config.js --config specPattern='$(ACCEPTANCE_SPECS)',retries=0 --expose API_PATH="$(API_PATH)",GLOSSARY_CACHING="$(ACCEPTANCE_CACHING)"
