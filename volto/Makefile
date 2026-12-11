### Defensive settings for make:
#     https://tech.davis-hansson.com/p/make/
SHELL:=bash
.ONESHELL:
.SHELLFLAGS:=-eu -o pipefail -c
.SILENT:
.DELETE_ON_ERROR:
MAKEFLAGS+=--warn-undefined-variables
MAKEFLAGS+=--no-builtin-rules

# The Volto development app. Its folder is CURRENT_DIR; the repository's
# root, with the packages, the Cypress specs, and the scripts, is one level up.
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

# The included file has targets, so name the default one.
.DEFAULT_GOAL:=help
include $(REPOSITORY_DIR)/acceptance-backend.mk

ACCEPTANCE_CACHING_SPECS=$(REPOSITORY_DIR)/cypress/tests/{edit-terms,session}.cy.js
# Cypress browser and specs, for example, in this folder,
# make ci-acceptance-test ACCEPTANCE_BROWSER=firefox ACCEPTANCE_SPECS=$(realpath ../cypress/tests/keyboard.cy.js)
ACCEPTANCE_BROWSER ?= electron
ACCEPTANCE_SPECS ?= $(REPOSITORY_DIR)/cypress/tests/**/*.cy.{js,jsx,ts,tsx}
# Set by ci-acceptance-test-caching: the backend caches the glossary terms.
ACCEPTANCE_CACHING ?=

ADDON_NAME='@bluedynamics/plone-glossary'

.PHONY: help
help: ## Show this help
	@echo -e "$$(grep -hE '^\S+:.*##' $(MAKEFILE_LIST) | sed -e 's/:.*##\s*/:/' -e 's/^\(.\+\):\(.*\)/\\x1b[36m\1\\x1b[m:\2/' | column -c2 -t -s :)"

# Dev Helpers

.PHONY: clean
clean: ## Clean environment
	@echo "$(RED)==> Cleaning Volto core and node_modules$(RESET)"
	rm -rf core node_modules
	rm -f ../cypress/node_modules

.PHONY: install
install: ## Installs the add-on in a development environment
	@echo "$(GREEN)Install$(RESET)"
	pnpm dlx mrs-developer missdev --no-config --fetch-https
	pnpm i
	make build-deps
	# The Cypress specs and support files in ../cypress import cypress-axe,
	# Testing Library, and Volto's constants. Cypress bundles them with
	# webpack, which looks for node_modules only in the folders above the
	# importing file, so ../cypress/node_modules links to this app's.
	ln -sfn ../volto/node_modules ../cypress/node_modules

.PHONY: consumer-check
consumer-check: ## Build a Volto project from the packages' tarballs, SHAPE=direct or policy
	node ../scripts/consumer-check.mjs --shape $(or $(SHAPE),direct)

.PHONY: start
start: ## Starts Volto, allowing reloading of the add-on during development
	pnpm start

.PHONY: build
build: ## Build a production bundle for distribution of the project with the add-on
	pnpm build

core/packages/registry/dist: $(shell find core/packages/registry/src -type f 2>/dev/null)
	pnpm --filter @plone/registry build

core/packages/components/dist: $(shell find core/packages/components/src -type f 2>/dev/null)
	pnpm --filter @plone/components build

.PHONY: build-deps
build-deps: core/packages/registry/dist core/packages/components/dist ## Build dependencies

.PHONY: i18n
i18n: ## Sync i18n
	pnpm --filter $(ADDON_NAME) i18n

.PHONY: ci-i18n
ci-i18n: ## Check if i18n is not synced
	pnpm --filter $(ADDON_NAME) i18n && git diff -G'^[^\"POT]' --exit-code

.PHONY: format
format: ## Format codebase
	pnpm prettier:fix
	pnpm lint:fix
	pnpm stylelint:fix

.PHONY: lint
lint: ## Lint, or catch and remove problems, in code base
	pnpm lint
	pnpm prettier
	pnpm stylelint --allow-empty-input
	pnpm typecheck
	node ../scripts/check-guides.mjs

.PHONY: test
test: ## Run unit tests
	pnpm test

.PHONY: ci-test
ci-test: ## Run unit tests in CI
	# Unit Tests need the i18n to be built
	VOLTOCONFIG=$(CURRENT_DIR)/volto.config.js pnpm --filter @plone/volto i18n
	CI=1 pnpm run test:ci
	# The tests of the scripts, the guide check's and the release workflow's,
	# with Node's own test runner
	node --test '../scripts/**/*.test.mjs'

## Acceptance
.PHONY: acceptance-frontend-dev-start
acceptance-frontend-dev-start: ## Start acceptance frontend in development mode
	RAZZLE_API_PATH=http://127.0.0.1:55001/plone pnpm start

.PHONY: acceptance-frontend-prod-start
acceptance-frontend-prod-start: ## Start acceptance frontend in production mode
	RAZZLE_API_PATH=$(API_PATH) pnpm build && pnpm start:prod

.PHONY: ci-acceptance-test-caching
ci-acceptance-test-caching: ## Run the cypress specs for cached terms against the caching backend
	$(MAKE) ci-acceptance-test ACCEPTANCE_SPECS='$(ACCEPTANCE_CACHING_SPECS)' ACCEPTANCE_CACHING=1

.PHONY: acceptance-test
acceptance-test: ## Start Cypress in interactive mode
	pnpm --filter @plone/volto exec cypress open --config-file $(REPOSITORY_DIR)/cypress.config.js --config specPattern='$(ACCEPTANCE_SPECS)',retries=0 --expose API_PATH="$(API_PATH)",GLOSSARY_CACHING="$(ACCEPTANCE_CACHING)"

.PHONY: ci-acceptance-test
ci-acceptance-test: ## Run cypress tests in headless mode for CI
	pnpm --filter @plone/volto exec cypress run --browser $(ACCEPTANCE_BROWSER) --config-file $(REPOSITORY_DIR)/cypress.config.js --config specPattern='$(ACCEPTANCE_SPECS)',retries=0 --expose API_PATH="$(API_PATH)",GLOSSARY_CACHING="$(ACCEPTANCE_CACHING)"
