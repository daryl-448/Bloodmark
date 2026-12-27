BLOOD ?= $(if $(wildcard .tools/blood),.tools/blood,blood)
NODE ?= node
BUN ?= $(if $(wildcard build/ui/node_modules/@oven/bun-linux-x64/bin/bun),build/ui/node_modules/@oven/bun-linux-x64/bin/bun,bun)
FLOWDOWN := 1a1bdbc1c19ecbb86d212914434cbb969047fb2a
MD4C := f9e5eb232b95b737373ae706648cb75bd259ed1a
SRC := workspace.blood package.blood $(wildcard lib/*.blood)
MDSRC := .deps/md4c/src
MD_ARCH ?= $(if $(filter x86_64,$(shell uname -m)),-march=x86-64-v3)

.PHONY: all check test integration verify refs flowdown md4c spec bench memory stream stream-compare stream-scale stream-ui
.PHONY: live live-test live-size live-usage replay replay-all browser browser-test stress
all: build/bloodmark

build:
	mkdir -p $@

build/bloodmark: $(SRC) $(wildcard cli/*.blood) | build
	$(BLOOD) build bloodmark.cli.main --opt 3 -o $@

check:
	$(BLOOD) check
	$(BLOOD) lint

test: build/bloodmark
	$(BLOOD) test

integration: build/bloodmark
	$(NODE) test/cli.mjs

verify: check test integration spec

stress: build/cases flowdown
	$(NODE) test/prefixes.mjs $(TEST_ARGS)

flowdown: REV := $(FLOWDOWN)
flowdown: REPO := localixai/flowdown
md4c: REV := $(MD4C)
md4c: REPO := mity/md4c
flowdown md4c:
	@test -d .deps/$@/.git || git init -q .deps/$@
	@if ! git -C .deps/$@ rev-parse --verify --quiet HEAD >/dev/null; then \
		git -C .deps/$@ fetch --depth=1 https://github.com/$(REPO).git $(REV) && \
		git -C .deps/$@ switch --detach $(REV); \
	fi
	@test "$$(git -C .deps/$@ rev-parse HEAD)" = "$(REV)" && git -C .deps/$@ diff --quiet HEAD -- || \
		{ printf '%s\n' 'Expected a clean .deps/$@ at $(REV)'; exit 1; }

refs: flowdown md4c

# Rebuild for each comparison so CC and MD_ARCH in the recorded metadata
# always describe the C binary used, even after switching compilers.
build/md4c: bench/md4c.c Makefile refs | build
	$(CC) -std=c11 -O3 $(MD_ARCH) -DNDEBUG -I$(MDSRC) $< $(addprefix $(MDSRC)/,md4c.c md4c-html.c entity.c) -o $@

build/timing: $(SRC) $(wildcard bench/*.blood) | build
	$(BLOOD) build bloodmark.timing.main --opt 3 -o $@

build/cases: $(SRC) $(wildcard bench/*.blood) | build
	$(BLOOD) build bloodmark.timing.cases.main --opt 3 -o $@

spec: build/bloodmark build/cases build/md4c
	$(NODE) bench/spec.mjs

bench: build/timing build/md4c
	CC="$(CC)" MD_ARCH="$(MD_ARCH)" BLOOD="$(BLOOD)" $(NODE) bench/compare.mjs

memory: build/timing build/md4c
	CC="$(CC)" MD_ARCH="$(MD_ARCH)" BLOOD="$(BLOOD)" $(NODE) bench/memory.mjs

build/stream: $(SRC) bench/stream.blood bench/package.blood | build
	$(BLOOD) build bloodmark.timing.stream.main --opt 3 -o $@

stream: build/bloodmark build/stream flowdown
	BLOOD="$(BLOOD)" $(NODE) bench/stream.mjs

stream-compare: build/bloodmark build/stream build/md4c
	CC="$(CC)" MD_ARCH="$(MD_ARCH)" BLOOD="$(BLOOD)" $(NODE) bench/stream.mjs --md4c

stream-scale: build/bloodmark build/stream flowdown
	BLOOD="$(BLOOD)" $(NODE) bench/scale.mjs

build/bloodmark.wasm: WASM_OPT := z
build/bloodmark-fast.wasm: WASM_OPT := 3
build/bloodmark.wasm build/bloodmark-fast.wasm: $(SRC) $(wildcard bench/wasm/*.blood) | build
	$(BLOOD) build bloodmark.webbench --emit cdylib --target wasm32-unknown-unknown --opt $(WASM_OPT) -o $@

stream-ui: build/bloodmark build/bloodmark.wasm build/bloodmark-fast.wasm flowdown
	NODE_ENV=production NODE_PATH="$(CURDIR)/build/ui/node_modules" BUN="$(BUN)" BLOOD="$(BLOOD)" $(NODE) bench/stream.mjs --ui

build/bloodmark-live.wasm: WASM_OPT := 3
build/bloodmark-live-small.wasm: WASM_OPT := z
build/bloodmark-live.wasm build/bloodmark-live-small.wasm: $(SRC) $(wildcard web/*.blood) | build
	$(BLOOD) build bloodmark.web --emit cdylib --target wasm32-unknown-unknown --opt $(WASM_OPT) -o $@

live: build/bloodmark-live.wasm

UI := NODE_ENV=production NODE_PATH="$(CURDIR)/build/ui/node_modules" BLOOD="$(BLOOD)" $(BUN) --no-install
ifneq ($(filter --spec,$(TEST_ARGS)),)
live-test browser-test: md4c
endif
ifeq ($(LIVE_WASM),build/bloodmark-live-small.wasm)
live-test browser-test browser: build/bloodmark-live-small.wasm
endif
live-test: live build/bloodmark build/bloodmark-fast.wasm flowdown
	$(NODE) test/wasm.mjs --reply
	$(UI) test/live.mjs $(TEST_ARGS)

live-size: live build/bloodmark-live-small.wasm build/bloodmark-fast.wasm build/bloodmark.wasm
	$(UI) bench/ui/size.mjs --live

live-usage: live flowdown
	$(UI) bench/ui/usage.mjs

ifneq ($(findstring compact,$(REPLAY_ARGS)),)
replay replay-all: build/bloodmark-live-small.wasm
endif
replay: live-test
	$(UI) bench/ui/replay.mjs $(REPLAY_ARGS)

replay-all: live-test
	$(UI) bench/ui/replay.mjs --cases=all --out=build/replay-all.json $(REPLAY_ARGS)

browser: live flowdown
	$(UI) bench/ui/build-browser.mjs
	$(NODE) bench/ui/browser.mjs $(BROWSER_ARGS)

browser-test: live build/bloodmark-fast.wasm flowdown
	$(UI) bench/ui/build-browser.mjs --test
	$(NODE) test/browser.mjs $(TEST_ARGS)
