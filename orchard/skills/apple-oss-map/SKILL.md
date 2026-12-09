---
name: apple-oss-map
description: "Routing index over the 194 public repositories in github.com/apple (snapshot 2026-12-09): which first-party repo fits a task, and which are archived, moved or restrictively licensed. Use when choosing a library or tool for server-side Swift or SwiftNIO, App Store Server API or receipt verification, Wallet passes, the Apple Ads Platform API, Linux containers on a Mac, Foundation Models, Core AI or Core ML model conversion, Pkl, Metal from C++ or game porting; when about to add a third-party dependency or hand-roll a parser, crypto or protocol code; or when writing a github.com/apple/... URL from memory."
allowed-tools:
  - Read
  - Grep
  - Glob
---

# Apple open-source map

## When to use

- Before adding a third-party package, or hand-writing something Apple already publishes.
- Before typing a `github.com/apple/<name>` URL or package dependency from memory. Names moved, and 31 repos were created in 2026.
- When a task touches Core AI, Foundation Models from Python, QUIC or HTTP/3 in SwiftNIO, Wallet pass signing, the Apple Ads Platform API, `project.xcproj` or `.keyx` files: read new-in-2026.md first.

## How to use it

1. Find the task in the routing table. If it is not there, Grep catalog.md (all 194 repos, grouped by category).
2. Check the repo's status and licence on its catalog.md line before recommending it.
3. If the line is tagged `[new 2026]`, read its entry in new-in-2026.md for requirements and maturity.
4. This skill says what each repo is for. It does not document APIs: open the repo's own documentation before writing code against it.

## Routing table

| I need to... | Use | Note |
|---|---|---|
| Parse a binary file or wire format in Swift | `swift-binary-parsing` | Instead of a hand-rolled byte reader |
| Verify App Store transactions, notifications or receipts on a server; call the App Store Server API | `app-store-server-library-node`, `-python`, `-java`, `-swift` | Pick by server language |
| Create, validate or sign an Apple Wallet pass | `pass-builder` | Early preview; macOS 14+ or Linux |
| Call the Apple Ads Platform API | `apple-ads-platform-api-node`, `-python`, `-java`, `-swift` | Handles OAuth for you |
| Run a Linux container on a Mac | `container` | CLI; Apple silicon, macOS 26+ |
| Run Linux containers from my own Swift code | `containerization` | Examples in `container-examples` |
| Package a Swift server as a container image | `swift-container-plugin` | SwiftPM plugin |
| Call the on-device Apple Intelligence model from Python | `python-apple-fm-sdk` | macOS 26+ only |
| Point a Foundation Models session at a hosted LLM, or trim its history | `foundation-models-utilities` | Swift; beta version |
| Run an open-source model on device with Core AI | `coreai-models` | Export recipes + Swift runtime; OS 27+ |
| Convert my own PyTorch model to Core AI | `coreai-torch` | Compress with `coreai-optimization` |
| Convert a model to Core ML | `coremltools` | Different toolchain from Core AI |
| Read or write Xcode's JSON `project.xcproj` | `xcode-project-format` | Swift library + CLI |
| Read or generate Keynote `.keyx` files | `creator-studio-doc-format` | Python; no Keynote needed |
| Parse command-line arguments in Swift | `swift-argument-parser` | |
| Deque, ordered set or dictionary, heap | `swift-collections` | |
| Chunk, combine, permute, sample sequences | `swift-algorithms` | |
| Debounce, throttle, merge async sequences | `swift-async-algorithms` | |
| Use the CryptoKit API on Linux | `swift-crypto` | Never `corecrypto` |
| Parse or verify X.509 certificates; ASN.1/DER | `swift-certificates`, `swift-asn1` | |
| Protocol Buffers in Swift | `swift-protobuf` | |
| Generate a Swift client or server from OpenAPI | `swift-openapi-generator` | With `swift-openapi-runtime`, `swift-openapi-urlsession` |
| Write a non-blocking network server or client | `swift-nio` | Plus `swift-nio-ssl`, `swift-nio-http2` |
| Use SwiftNIO on iOS/macOS over Network.framework | `swift-nio-transport-services` | |
| Serve HTTP/3 or QUIC from Swift | `swift-nio-http3` + `swift-nio-quic` | No stable API yet |
| Speak SSH from Swift | `swift-nio-ssh` | Library, not a CLI |
| Share HTTP request/response types | `swift-http-types` | |
| Log, emit metrics, trace in server Swift | `swift-log`, `swift-metrics`, `swift-distributed-tracing` | API packages; backends are separate |
| Send swift-log output to OSLog with redaction | `swift-log-oslog` | |
| Read layered config (files, environment) | `swift-configuration` | |
| Make system calls with file paths and descriptors | `swift-system` | |
| Homomorphic encryption, private information retrieval | `swift-homomorphic-encryption` | Sample server: `pir-service-example` |
| Call Metal from C++ | `metal-cpp` | Header-only, C++17 |
| Port a game or engine to Apple platforms | `game-porting-toolkit` | Agent skills + samples |
| Use Apple frameworks from Unity or Godot | `unityplugins`, `plugins-for-godot` | |
| Script RealityKit in JavaScript; extend Reality Composer Pro | `realitykitscripting`, `reality-composer-pro-plugin` | Both beta |
| Use OpenUSD from Swift | `SwiftUsd` | Needs C++ interop |
| Typed, validated configuration as code | `pkl` | Bindings: `pkl-swift`, `pkl-go`, `pkl-spring` |
| Look up MDM or Declarative Device Management schemas | `device-management` | Data, not code |
| Generate site-compatible passwords, find change-password URLs | `password-manager-resources` | JSON quirks data |

## Reading status

- **Archived (42 repos).** Read-only. Do not start new work on one; its catalog.md line or README usually names the successor.
- **Stale (15 repos).** Not archived but last pushed before 2026, mostly `sample-*` repos. Treat the code as dated to its last push.
- **Push date is not liveness.** `GCGC`, `swift-statsd-client` and `batch-processing-gateway` are archived yet were pushed in 2026. Check the archived flag first.
- **Stars are not liveness.** The five most-starred archived repos are `darwin-xnu`, `turicreate`, `tensorflow_macos`, `HomeKitADK` and `cups`.
- **`NOASSERTION` (23 repos, 9 not archived).** GitHub found a licence file but not a standard one. Read LICENSE before reuse. **`none detected` (6 repos)** means no licence file at all, for example `homebrew-apple` and `apple-root-program`.

## Gotchas

- **The Swift toolchain is not in apple/.** The snapshot has no `swift`, `swift-package-manager`, `swift-format`, `swift-evolution`, `sourcekit-lsp`, `swift-docc-plugin` or `llvm-project`, although older READMEs here still link to each of them under `github.com/apple/`. Newer READMEs link `swift-evolution`, `swift-format` and `swift-docc-plugin` under `github.com/swiftlang/`. Verify the org before writing any of these URLs.
- **The Darwin mirrors are dead ends.** `darwin-xnu`, `darwin-libpthread` and `darwin-libplatform` are archived legacy mirrors; their descriptions say they were replaced by `apple-oss-distributions/xnu`, `/libpthread` and `/libplatform`.
- **Frozen compiler forks point at a repo that is also gone.** `swift-llvm`, `swift-clang`, `swift-lldb`, `swift-compiler-rt`, `swift-libcxx` and `swift-clang-tools-extra` say development moved to `apple/llvm-project`, which is not in this snapshot either.
- **`corecrypto` is source for verification, not a dependency.** Its README says apps should not use it and its licence is evaluation-only with no redistribution. Use CryptoKit or `swift-crypto`. `security-pcc` is likewise published for security research only.
- **Look-alike families do different jobs.** `app-store-server-library-*` (purchases) and `apple-ads-platform-api-*` (advertising) are unrelated, four languages each. `coreai-torch`, `coreai-optimization` and `coreai-models` are three stages of one Core AI workflow; `coremltools` is the separate Core ML converter. `container` is the CLI, `containerization` the Swift package, `swift-container-plugin` builds images of Swift services.
- **Several packages are now compatibility shells.** `swift-service-context` tells new code to use `swift-distributed-tracing`. `swift-atomics` says it is largely superseded by `Atomic` in the Synchronization module since Swift 6.0. `swift-statsd-client` and `swift-distributed-tracing-extras` are deprecated and archived.
- **`swift-network-evolution` and `swift-tls` are not for apps.** All their types are SPI; the README tells Apple-platform apps to use the system Network.framework. `swift-tls` only does the TLS 1.3 handshake for QUIC; for TLS on NIO channels use `swift-nio-ssl`.
- **Samples are period pieces.** `sample-food-truck` (WWDC22) was last pushed in 2023, `sample-backyard-birds` (WWDC23) in 2023, and the nine `sample-cloudkit-*` repos between 2022 and 2024. Six of the CloudKit READMEs still link to the old names `cloudkit-sample-*`. Do not copy them as current best practice without checking today's APIs.
- **A README's package URL or name can differ from the repo name.** `pass-builder` uses `github.com/apple/PassBuilder.git`; `coreai-optimization` installs as `coreai-opt`; `python-apple-fm-sdk` installs as `apple-fm-sdk`; `reality-composer-pro-plugin` shows the placeholder `<this repo>`. Copy the dependency line from the README, not from the repo name.
- **Detected licence and README can disagree.** `apple-ads-platform-api-node` and `-python` show `NOASSERTION` while their READMEs say MIT; the Swift and Java siblings are detected as MIT.
- **Not everything Apple-adjacent is here.** READMEs in this data link to `swift-server/async-http-client` and `swift-otel/swift-otel`; those live in other organisations. If a name is not in catalog.md, do not invent an `apple/` URL for it.

> See catalog.md for all 194 repos with language, licence and status.
> See new-in-2026.md for what the 31 repos created in 2026 do and when to use them.
