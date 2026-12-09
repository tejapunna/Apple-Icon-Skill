# apple/ repositories created in 2026 (31)

These repos were created between 2026-02-16 and 2026-11-16, so a model trained before then has no
memory of them. Everything below is taken from each repo's README and GitHub metadata in the
2026-12-09 snapshot. Names in backticks (packages, products, tools, types) are copied from the
READMEs; anything not listed here was not in the README, so open the repo's documentation
before writing code against it.

Meta line format: language | licence (as detected by GitHub) | created | last push.

## On-device AI and models

### python-apple-fm-sdk
Python | Apache-2.0 | created 2026-02-25 | last push 2026-12-08
- What: Python bindings for the Foundation Models framework. Runs the on-device system model behind Apple Intelligence on macOS. Installed with pip as `apple-fm-sdk`, imported as `apple_fm_sdk`.
- Reach for it when a Python script must call the on-device model: batch inference to evaluate a Swift app's Foundation Models feature, streaming text generation, guided generation into typed Python classes, or analysing transcripts exported from a Swift app.
- Needs macOS 26.0+, Xcode 26.0+ with the SDK agreement accepted, Python 3.10+, and Apple Intelligence turned on on a compatible Mac. The README covers macOS only.
- Not yet taking contributions.

### foundation-models-utilities
Swift | Apache-2.0 | created 2026-06-08 | last push 2026-11-02
- What: Swift package (product `FoundationModelsUtilities`) of add-ons for the Foundation Models framework. Its description calls them "emerging and experimental patterns".
- Three parts: `ChatCompletionsLanguageModel`, which talks to any server that uses the chat completions REST API; history-management profile modifiers that drop completed tool calls, keep a rolling window, or summarise earlier entries; and `Skills`, which add task directions to a session transcript just in time.
- Reach for it when a Foundation Models session should use a hosted or local LLM server instead of the system model, or when a transcript is outgrowing the context window.
- Supported platforms: Apple platforms and select Linux distributions like Ubuntu. The README's dependency line is `from: "1.0.0-beta6"`. It also ships a `skills/` folder for coding agents.

### coreai-models
Swift | BSD-3-Clause | created 2026-06-08 | last push 2026-12-08
- What: the model catalogue for Core AI. Holds per-model export recipes (from Hugging Face and other sources) that produce `.aimodel` files, Python primitives for authoring models in PyTorch, a Swift package of runtime utilities for running the models in an app, and CLI tools for running exported models on a Mac.
- Reach for it when you want a known open-source model running on device with Core AI and need both the export recipe and the Swift integration code (for example tokenizers for language models, or multi-model diffusion pipelines). `uv run coreai.model.registry --list-models` lists what is supported.
- It also contains a coding-agent plugin, `coreai-skills`, with the skills `working-with-coreai`, `model-authoring`, `model-compression-exploration` and `auditing-helper-reuse`. The README gives install steps for Claude Code, Codex CLI, Gemini CLI and OpenCode.
- Needs `uv` for export. Running and app integration need macOS and iOS 27.0+ and Xcode 27.0+.

### coreai-torch
Python | BSD-3-Clause | created 2026-05-26 | last push 2026-12-08
- What: pip package `coreai-torch` that bridges PyTorch and Core AI. Its entry point `TorchConverter` takes a `torch.export.ExportedProgram` (or an `nn.Module` plus an export function) and produces Core AI IR, the IR the Core AI compiler and runtime consume.
- Also the place to author models from PyTorch: a composite op library, custom op lowerings, and inline Metal GPU kernels.
- Reach for it when you have your own PyTorch model to bring to Core AI. For ready-made recipes use coreai-models; for weight compression use coreai-optimization. This is not coremltools, which targets the Core ML format.

### coreai-optimization
Python | BSD-3-Clause | created 2026-05-26 | last push 2026-12-07
- What: quantization, palettization (codebook-based compression) and pruning for PyTorch models, tuned for deployment on Apple silicon via Core AI.
- The pip package is `coreai-opt` (module `coreai_opt`), not the repo name. A nightly build is published as `coreai-opt-nightly` and provides the same module.
- Reach for it when a PyTorch model needs compressing before it is deployed through Core AI. Its README describes coreai-torch as "the upstream step before optimization" and coreai-models as the source of ready-to-run optimized models.

## Networking and server-side Swift

### swift-network-evolution
Swift | Apache-2.0 | created 2026-05-29 | last push 2026-12-08
- What: the implementations of Network.framework's core networking objects and protocol stack, including QUIC, as a Swift package for cross-platform projects such as SwiftNIO.
- Do not add it to an Apple-platform app: the README says apps on macOS, iOS and other Apple platforms should use the Network.framework that ships with the OS.
- All exposed types are marked SPI and can change at any time, with no support guarantees. Scope is limited to supporting specific projects such as QUIC in SwiftNIO.
- Needs Swift 6.3+, and macOS 26.0+, Linux (Ubuntu 22.04+) or Android API 23+. While it is 0.x the README says to adopt it with `.upToNextMinor(from: "0.1.0")`.

### swift-tls
Swift | Apache-2.0 | created 2026-05-29 | last push 2026-12-08
- What: a minimal, Swift-native TLS 1.3 handshake whose purpose is to support QUIC in swift-network-evolution.
- It is not a general TLS library. It supports a minimal feature set, intentionally does not negotiate older TLS versions, and all types are SPI. For TLS on SwiftNIO channels use swift-nio-ssl.
- Needs Swift 6.3+, and macOS 26.0+, Linux (Ubuntu 22.04+) or Android API 24+. Pull requests that add functionality are not accepted at this time.

### swift-nio-quic
Swift | Apache-2.0 | created 2026-06-11 | last push 2026-11-26
- What: QUIC for SwiftNIO (product `NIOQUIC`). It binds SwiftNIO to the Swift QUIC implementation in swift-network-evolution and uses swift-tls and swift-nio-quic-helpers.
- Reach for it when a server-side Swift service needs QUIC, usually together with swift-nio-http3.
- Still in active development with no stable API and no support guarantees. The README says to depend on it with `.upToNextMinor(from: "0.6.0")`.
- Needs Swift 6.4+, and macOS 27.0+ or Linux (Ubuntu 22.04+).

### swift-nio-http3
Swift | Apache-2.0 | created 2026-06-11 | last push 2026-12-02
- What: an HTTP/3 implementation (product `NIOHTTP3`) used with swift-nio-quic and swift-nio to build HTTP/3 clients and servers.
- Reach for it when you need HTTP/3 in SwiftNIO. For HTTP/2 use swift-nio-http2, which has 1.x releases.
- Still in active development with no stable API. The README says to depend on it with `.upToNextMinor(from: "0.1.0")`.
- Needs Swift 6.4+, and macOS 27.0+ or Linux (Ubuntu 22.04+).

### swift-nio-quic-helpers
Swift | Apache-2.0 | created 2026-06-11 | last push 2026-10-19
- What: types that support the integration of swift-nio-quic and swift-nio-http3.
- It is glue between those two packages. The README does not describe a use on its own, so start from swift-nio-quic or swift-nio-http3.
- No stable API yet. Needs Swift 6.3+, and macOS 26.0+ or Linux (Ubuntu 22.04+).

### swift-log-oslog
Swift | Apache-2.0 | created 2026-08-11 | last push 2026-12-08
- What: a swift-log backend for Darwin `OSLog`, described as privacy aware.
- The README documents the `SensitivityAttribute` product: a `Sensitivity` attribute (`.sensitive`, `.public`) for log metadata, and `RedactionLogHandler`, a handler wrapper that rewrites metadata not tagged `.public` to `<redacted>` before forwarding.
- Reach for it when code that already logs through swift-log should write to OSLog on Apple platforms, or needs metadata redaction.
- Version in the README is `.upToNextMinor(from: "0.1.0")`.

## Apple services SDKs

### pass-builder
Swift | Apache-2.0 | created 2026-06-05 | last push 2026-11-17
- What: a Swift library (product `PassBuilder`) and a command-line tool, `buildpass`, for creating, validating and signing Apple Wallet passes. It builds `pass.json`, manages images, generates the manifest and signs the `.pkpass` bundle. All pass styles are supported.
- It can import `.pkpasstemplate` bundles made with Pass Designer for Mac, so a pass can be designed visually and then personalised, built and signed in code or with `buildpass personalize`, `buildpass sign` and `buildpass validate`.
- Reach for it when a server or tool must issue Wallet passes. Runs on macOS 14+ or Linux with Swift 6.3+.
- Signing needs a Pass Type ID certificate (`.p12`) and the Apple WWDR intermediate certificate.
- Early preview: APIs may change without notice. The README's package URL is `https://github.com/apple/PassBuilder.git`, which differs from the repo name in this snapshot.

### apple-ads-platform-api-node
TypeScript | NOASSERTION | created 2026-05-11 | last push 2026-10-13
- What: Node.js/TypeScript client for the Apple Ads Platform API, published on npm as `@apple/apple-ads-platform`. Built on axios, ships its own type declarations, and performs the OAuth flow for you.
- Reach for it when a Node service manages Apple Ads campaigns, keywords or brands. Three auth modes: private key file, a custom client-secret provider, or your own access-token provider.
- The README says to pin a specific version and to create one client per process and share it.
- Licence: GitHub reports NOASSERTION, the README says MIT.

### apple-ads-platform-api-python
Python | NOASSERTION | created 2026-05-11 | last push 2026-10-13
- What: Python client for the Apple Ads Platform API, published on PyPI as `apple-ads-platform` (package `apple_ads_platform`). A builder creates a client that performs the OAuth flow for you.
- Reach for it when a Python service or script calls the Apple Ads Platform API. Same three auth options as the Node library.
- Needs Python 3.12 or newer. The README says to pin a specific version.
- Licence: GitHub reports NOASSERTION, the README says MIT.

### apple-ads-platform-api-java
Java | MIT | created 2026-08-14 | last push 2026-10-13
- What: Java client for the Apple Ads Platform API, on Maven Central as `com.apple.ads:apple-ads-platform`. It builds a Retrofit2-based client that performs the OAuth flow for you.
- Reach for it when a JVM service calls the Apple Ads Platform API. Same three auth options as the Node library.
- Needs Java 21 or newer. The README says to pin a specific version.

### apple-ads-platform-api-swift
Swift | MIT | created 2026-07-22 | last push 2026-10-26
- What: Swift client for the Apple Ads Platform API (product `AppleAdsClient`), built on Swift OpenAPI Generator. Handles authentication and token lifecycle.
- Reach for it when a Swift server or tool calls the Apple Ads Platform API. It can run as a swift-service-lifecycle `Service`, and can build its configuration from a `ConfigReader`; the README says both package traits (`ServiceLifecycle`, `Configuration`) are enabled by default.
- Dependency line in the README is `from: "1.0.0"`.
- All four Ads libraries point to the Apple Ads Platform API documentation on developer.apple.com for models and endpoints. They are unrelated to the app-store-server-library-* family.

## Developer tools, formats and samples

### xcode-project-format
Swift | Apache-2.0 | created 2026-09-15 | last push 2026-10-08
- What: a Swift library (module `XcodeProjectFormat`, types under the `XCSchema` namespace) for reading, writing and manipulating Xcode's JSON-based `project.xcproj` format, plus a small CLI, `xcprojformatter`.
- Reach for it when writing a project generator, linter, verifier or validator, instead of hand-parsing the JSON or reverse-engineering the format.
- The README only talks about `project.xcproj`; it makes no claim about other project file formats.
- Needs Swift 6.1+ and macOS 14+ (it also builds on non-Darwin platforms). Dependency line is `from: "0.1.0"`.

### creator-studio-doc-format
Python | Apache-2.0 | created 2026-11-16 | last push 2026-11-20
- What: Python library (pip `creator-studio-doc-format`) for Apple Creator Studio documents, starting with Keynote presentations in Keynote Interchange Format (`.keyx`).
- It reads slides, text, images, tables, charts and styles from a `.keyx` file, creates presentations from scratch or from a theme, edits them, and checks them against the format's rules before saving.
- Reach for it when code must generate or modify Keynote decks without Keynote: it needs no Apple device and no network connection. To preview, open the file in Keynote; to convert to PDF and other formats, the README points to the Creator Studio Document Exporting API.
- Needs Python 3.13+. Includes an agent skill, installed with `gh skill install apple/creator-studio-doc-format creator-studio-doc-format`.

### truetype-hinting-interpreter-example
Swift | MIT | created 2026-06-11 | last push 2026-11-06
- What: Apple's TrueType hinting bytecode interpreter, written in memory-safe Swift.
- It is published as a reference for writing high-performance Swift, not as a font library to depend on.
- Reach for it when you want a real example of fast, memory-safe Swift to study, with benchmarks under `Benchmarks/GlyphHinting`.
- Requires macOS 27.0 or later (Xcode 27 or later).

### container-examples
Swift | Apache-2.0 | created 2026-10-23 | last push 2026-11-30
- What: worked examples for the `container` tool and the Containerization Swift package.
- Six examples: develop in a container machine with VS Code over SSH; two local Kubernetes setups with `container cluster`; a workflows lab that takes a Swift server app with Postgres through `container machine`, `container` and `container cluster`; a roughly 50-line Swift program that runs a Linux container with Containerization; and `containerization-sandboxy`, which runs coding agents in isolated Linux VMs with host mounts and a network allowlist.
- Reach for it before writing container or Containerization code from memory: each example has its own README with prerequisites and steps.

### rules_servicetalk
Starlark | Apache-2.0 | created 2026-03-27 | last push 2026-10-02
- What: Bazel rules for ServiceTalk, Apple's JVM network application framework.
- Reach for it when a Bazel build uses ServiceTalk. It registers a ServiceTalk toolchain and provides proto rules and a `service_talk_proto_library` rule.
- The README warns that ServiceTalk is tied to protobuf 3.25.8 and recommends against also including the `protobuf` or `java_grpc` Bazel rules, because their protoc versions can clash.

### pkl-workshop
Pkl | Apache-2.0 | created 2026-11-05 | last push 2026-11-08
- What: materials for attendees of the Pkl workshop at KubeCon NA 2026, with setup steps for the `pkl` CLI and editor plugins.
- It is not a library and does not accept contributions.
- Reach for it only as a hands-on Pkl tutorial. For real use start from pkl, the language bindings (pkl-swift, pkl-go, pkl-spring) and pkl-pantry.

## Graphics, games and spatial

### metal-cpp
C++ | Apache-2.0 | created 2026-06-05 | last push 2026-10-20
- What: a header-only, low-overhead C++ interface to Metal for C++ graphics code such as game engines. It maps Metal's Objective-C classes, constants and enums into C++ and also covers MetalFX, with Foundation and QuartzCore wrappers.
- Reach for it when a C++ codebase must call Metal directly instead of going through a hand-written Objective-C shim.
- The repo is new on GitHub but the project is not: its changelog starts at macOS 12 / iOS 15 and runs to macOS 27.0.1 / iOS 27.0.1.
- Requires C++17. Objects are reference counted by hand, not by ARC, so read the README's memory section before use.

### game-porting-toolkit
no language detected | Apache-2.0 | created 2026-06-08 | last push 2026-06-08
- What: resources for porting existing games and engines to Apple platforms: a set of coding-agent skills (expert skills on Metal 4, MetalFX, shader compilation, platform frameworks and debugging tools, plus workflow skills for a milestone-based port), metal-cpp as a git submodule, and code samples.
- Reach for it when porting a game. Install the `game-porting-skills` plugin and follow its workflow; the README gives steps for Claude Code, Codex CLI and Gemini CLI. The sample "Starting a Game Port with Metal" is a chapter-based tutorial.
- Clone with `--recurse-submodules` so metal-cpp is populated.
- Prerequisites: Apple silicon Mac, macOS 27, Xcode 27, Game Porting Toolkit 4. No pull requests accepted. Created and last pushed on the same day.

### plugins-for-godot
Objective-C++ | MIT | created 2026-06-06 | last push 2026-11-18
- What: two plugins for the Godot game engine on Apple platforms.
- `godotrealitykit` renders Godot games with RealityKit on visionOS, with immersive experiences and a volumetric camera mode.
- `godotphase` brings the PHASE spatial audio framework to Godot on macOS, iOS, tvOS and visionOS.
- Reach for it when a Godot project targets visionOS or needs PHASE audio. For Unity the counterpart is unityplugins.

### realitykitscripting
Swift | MIT | created 2026-06-05 | last push 2026-08-24
- What: JavaScript bindings for RealityKit with type-safe Swift interop. Scripts are attached to RealityKit entities, and your own Swift types can be exposed to JavaScript.
- Reach for it when entity behaviour should be written or changed as JavaScript instead of compiled Swift.
- Beta: the public API may change, and pull requests are not accepted. The README's package URL is `https://github.com/apple/RealityKitScripting.git` with no fixed version in the example.

### reality-composer-pro-plugin
Swift | MIT | created 2026-06-05 | last push 2026-07-01
- What: a Swift package (module `RealityComposerPro`) with the protocol-based API for building plugins for Reality Composer Pro.
- Plugins extend Reality Composer Pro with custom RealityKit components, entity actions and systems.
- Reach for it when writing such a plugin. Beta: the API is not stable and pull requests are not accepted.
- The README's install snippet has the placeholder `<this repo>` for the package URL.

### StreamingSession
C# | MIT | created 2026-02-16 | last push 2026-08-12
- What: supplementary materials for streaming an OpenXR experience from a CloudXR application on a Windows computer to visionOS and iOS devices. Contains `StreamingSession-WindowsApp`, `StreamingSession-OpenXRSample`, and `StreamingSession.xcframework` for iOS.
- Reach for it when building the computer-side endpoint for the Foveated Streaming framework on visionOS, or the iOS client with the xcframework, which the README says has a similar API.
- Needs a Windows computer with Visual Studio 2022 or later, the NVIDIA CloudXR SDK, and an Apple Vision Pro or iOS device on the same network.

## Security and policy

### corecrypto
C++ | NOASSERTION | created 2026-05-22 | last push 2026-05-22
- What: source of corecrypto, the low-level cryptographic library under the Security framework, CryptoKit and CommonCrypto. Includes formal verification material (ML-KEM and ML-DSA) under `corecrypto_verify`.
- Do not use it in an app or product. The README says it provides no developer programming interface and should not be used by iOS, iPadOS or macOS apps.
- The default licence is an evaluation-only Internal Use License Agreement: internal use for verifying security characteristics, no redistribution. Some Isabelle files carry more permissive licences.
- Reach for it only to read or verify Apple's implementations. For application crypto use CryptoKit or swift-crypto. No external contributions; created and last pushed on the same day.

### apple-root-program
no language detected | none detected | created 2026-02-19 | last push 2026-11-06
- What: the official policy documentation for the Apple Root Program, which sets requirements for certification authorities whose root certificates are included in Apple operating systems and devices. The policy is in `policy.md`.
- It contains documents, not code. The README says "All rights reserved" and there is no licence file.
- Reach for it when you need the current root program policy text; it was previously published at apple.com/certificateauthority/ca_program.html. The README lists only the policy document.

### pcc-vre-pir-service
Swift | Apache-2.0 | created 2026-07-24 | last push 2026-08-19
- What: `vrepir`, a test server that plays the external Private Information Retrieval server for Visual Lookup inside the Private Cloud Compute Virtual Research Environment. It builds a clustered PIR-ready database, serves encrypted queries over gRPC, and packages assets into a cryptex.
- Reach for it only for security research on Private Cloud Compute with the `pccvre` tool. The README calls it a research and testing tool, not a production component.
- Builds on swift-homomorphic-encryption. For a PIR server for Live Caller ID Lookup or NEURLFilter, look at pir-service-example instead.
- Needs an Apple silicon Mac able to run the VRE, macOS 26 or newer and a Swift 6.2 toolchain.
