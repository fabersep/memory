# Security policy

## Reporting a vulnerability

Please report security problems privately through [GitHub private vulnerability reporting](https://github.com/fabersep/memory/security/advisories/new) (the **Report a vulnerability** button on the repository's Security tab). Do not open a public issue for them.

Include the version (`faber-memory --version`), your AI tool and operating system, and the smallest steps that show the problem. Use made-up data: leave out real secrets, private code, file paths, account names and the contents of your memory.

## Supported versions

Fixes go into the latest release on npm. Update with `npm install -g @fabersep/memory@latest` and run `faber-memory init` again.

## What is in scope

The `faber-memory` command line, its MCP server, the local review page (`faber-memory web`), the files `init` writes into your AI tools, and the documents in this repository. Problems in the AI tools, Git hosts or model providers that FaberSEP Memory works with belong with those projects. What is stored where, and what leaves your machine, is described in [Trust, privacy and cost](docs/trust-privacy-cost.md).
