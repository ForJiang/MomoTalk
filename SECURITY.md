# Security Policy

## Supported Versions

| Version | Supported |
| ------- | ------------------ |
| 1.33.x  | :white_check_mark: |
| < 1.33  | :x:                |

## Security Architecture & Boundaries

- **Desktop Process Isolation**: Electron `BrowserWindow` runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`; privileged operations are exposed exclusively through `preload.js` (`contextBridge`).
- **Local HTTP Server & CSP**: Desktop serves local static assets strictly on `127.0.0.1` gated by a per-installation random path token, `realpath` symlink checks, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy` headers (matching CSP meta policies are emitted in Web static builds).
- **Credential Protection**: API keys are encrypted via Electron OS keychain (`safeStorage`) or non-extractable WebCrypto AES-GCM-256 keys in IndexedDB, with no cleartext disk fallback.
- **Proxy SSRF Protection (`core/proxy.js`)**: Blocks cloud metadata hosts, unspecified/link-local IPv4 & IPv6 addresses, DNS-rebinding resolutions pointing to blocked ranges, and strips `Authorization` / `Cookie` / `X-Api-Key` across cross-origin redirects. Local loopback (`127.0.0.1` / `localhost`) and private LAN endpoints remain intentionally reachable so local Ollama, VoiceStudio, GPT-SoVITS, and RVC services work out of the box.
- **3D Cafe Isolation**: `postMessage` listeners verify both `event.source` and `event.origin`; dynamic metadata from external `.glb` packs is HTML-escaped before UI rendering, and pack file access is guarded by `safeResolvePackFile` (`realpathSync` + extension allowlist).
- **Optional External Installer Notice**: The in-app Ollama setup assistant invokes upstream Ollama's official install scripts (`ollama.com/install.sh` / `install.ps1`) or optional China `gh-proxy` mirrors over HTTPS without pinned release checksums; security-sensitive users should install Ollama directly via official signed packages.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on `https://github.com/ForJiang/MomoTalk/security/advisories` or contact the maintainer (`jianghaoda.1@outlook.com`) with reproduction steps and affected versions. Initial triage feedback is typically provided within 7 days.
