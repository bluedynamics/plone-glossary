# The acceptance backend of the Plone glossary: the robot server in Docker.
# An app's Makefile includes this file, for example
# include $(REPOSITORY_DIR)/acceptance-backend.mk
# and keeps the Cypress browser and specs for itself.
# The including Makefile sets .DEFAULT_GOAL (else this file's first target is its default) and REPOSITORY_DIR first.

PLONE_VERSION=6.2.3
DOCKER_IMAGE_ACCEPTANCE=plone/server-acceptance:${PLONE_VERSION}
# Acceptance backend: the stock acceptance image, with collective.glossary
# installed when the container starts, and a multilingual site with the
# language roots /en, /de and /it from plone.volto:multilingual.
# Each test creates its content over the REST API, see cypress/support/fixture.js.
# collective.glossary 3.2.0 declares its namespace with pkg_resources, which
# Plone 6.2 no longer ships; horse-with-no-namespace (pinned by the image's
# constraints) makes that declaration work.
# A second backend caches the glossary terms as a production site with
# plone.app.caching does: installed before collective.glossary, whose install
# maps its ruleset to terse caching (10 seconds in the browser, 5 minutes in
# a proxy, answers to logged-in requests private, Vary on Accept,
# Authorization and Origin). With ACCEPTANCE_CACHING set, cypress/support/e2e.js enables
# caching and maps only that ruleset, so Volto's own requests stay uncached.
# Only the specs that request terms after a write and after a session change
# run there: the browser keeps the answers without a login across the tests
# of a spec, so specs that create new terms in every test would get the
# terms of the test before.
# pip has explicit network bounds, so an unreachable package index stops the
# container within minutes, with the reason in the log.
ACCEPTANCE_CONTAINER=plone-glossary-acceptance-backend
ACCEPTANCE_ADDONS=collective.glossary==3.2.0 horse-with-no-namespace
ACCEPTANCE_CONFIGURE_PACKAGES=plone.app.contenttypes,plone.restapi,plone.volto,plone.volto.cors,collective.glossary
ACCEPTANCE_APPLY_PROFILES=plone.app.contenttypes:plone-content,plone.restapi:default,plone.volto:multilingual,collective.glossary:default
ACCEPTANCE_CACHING_APPLY_PROFILES=plone.app.contenttypes:plone-content,plone.restapi:default,plone.volto:multilingual,plone.app.caching:default,collective.glossary:default
ACCEPTANCE_PIP_OPTIONS=--timeout 20 --retries 2 --progress-bar off --disable-pip-version-check --root-user-action=ignore
ACCEPTANCE_BACKEND_COMMAND=/app/bin/pip install $(ACCEPTANCE_PIP_OPTIONS) --constraint /app/constraints.txt $(ACCEPTANCE_ADDONS) && exec /app/bin/robot-server plone.app.robotframework.testing.VOLTO_ROBOT_TESTING
ACCEPTANCE_BACKEND_RUN=docker run --rm --init --name $(ACCEPTANCE_CONTAINER) -p 55001:55001 -e CONFIGURE_PACKAGES=$(ACCEPTANCE_CONFIGURE_PACKAGES) -e APPLY_PROFILES=$(ACCEPTANCE_APPLY_PROFILES) --entrypoint /bin/sh

.PHONY: acceptance-backend-start
acceptance-backend-start: ## Start backend acceptance server
	$(ACCEPTANCE_BACKEND_RUN) -it $(DOCKER_IMAGE_ACCEPTANCE) -c '$(ACCEPTANCE_BACKEND_COMMAND)'

.PHONY: ci-acceptance-backend-start
ci-acceptance-backend-start: ## Start backend acceptance server in headless mode for CI
	$(ACCEPTANCE_BACKEND_RUN) -i $(DOCKER_IMAGE_ACCEPTANCE) -c '$(ACCEPTANCE_BACKEND_COMMAND)'

.PHONY: ci-acceptance-backend-caching-start
ci-acceptance-backend-caching-start: ## Start backend acceptance server with plone.app.caching in headless mode
	$(MAKE) ci-acceptance-backend-start ACCEPTANCE_APPLY_PROFILES=$(ACCEPTANCE_CACHING_APPLY_PROFILES)

.PHONY: acceptance-backend-stop
acceptance-backend-stop: ## Stop and remove the backend acceptance container
	docker rm -f $(ACCEPTANCE_CONTAINER) >/dev/null 2>&1 || true

# For trying an app by hand. scripts/sample-content.mjs says what it adds,
# and why the acceptance specs need a fresh backend afterward.
.PHONY: acceptance-sample-content
acceptance-sample-content: ## Add sample pages and matching glossaries to the running acceptance backend
	API_PATH=$(API_PATH) node $(REPOSITORY_DIR)/scripts/sample-content.mjs
