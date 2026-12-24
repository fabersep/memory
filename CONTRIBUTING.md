# Contributing to FaberSEP Memory

Thanks for helping. Bug reports, doc fixes and pull requests are all welcome.

## Report a bug

[Open an issue](https://github.com/fabersep/memory/issues) with this short template:

```text
What I ran:
What I expected:
What happened (a few lines, not a full log):
faber-memory version (faber-memory --version):
Engine (Claude Code, Antigravity, Codex, Cursor, Claude Desktop):
OS and Node.js version:
```

Use a small made-up example. Never post secrets, private code, real paths, account names or the contents of your memory. If `doctor` output helps, paste only the lines that say `WARN` or `FAIL` and replace paths and names first; do not paste a whole `doctor --json` report or your startup index.

**Security problems and anything sensitive:** do not post them in a public issue. [Report them privately](https://github.com/fabersep/memory/security/advisories/new) instead; see the [security policy](SECURITY.md).

## Make a change

```bash
git clone https://github.com/fabersep/memory.git
cd memory
npm install
npm test
```

`npm test` is safe to run: it does not touch your real AI tools. To try the command line by hand, use a throwaway home folder so your real configuration is left alone:

```bash
tmp="$(mktemp -d)" && export HOME="$tmp" FABER_USER_HOME="$tmp" FABER_MEMORY_HOME="$tmp/cfg"
chmod +x dist/src/cli.js && mkdir "$tmp/bin" && ln -s "$PWD/dist/src/cli.js" "$tmp/bin/faber-memory" && export PATH="$tmp/bin:$PATH"
faber-memory init --engine claude-code
```

Run that in a separate terminal session, from the repository folder. The second line puts your build on `PATH` as `faber-memory`, because `init` stops when that command is missing. `init` without these variables (or `npm link` followed by `faber-memory init`) changes your real setup: it writes a block into your global instruction files (for example `~/.claude/CLAUDE.md`), registers an MCP server in your tools' settings and creates `~/.faber/memory`. Preview with `init --preview` and undo with `init --undo`; see [Trust, privacy and cost](docs/trust-privacy-cost.md).

- **Specs come first.** Behavior is defined in `docs/features/<NN>-<slug>/prd.md` and `acceptance_criteria.md` ([FaberSEP Spec](https://github.com/fabersep/spec)). A change in behavior updates its spec in the same pull request; a new capability gets a new feature folder.
- **Zero runtime dependencies and no native addons.** Only `devDependencies` are allowed.
- **Keep L0 deterministic.** Nothing time-, machine- or count-dependent may reach the compiled `MEMORY.md`.
- **Tests:** `npm test` builds with `tsc` and runs `node --test`. Add a test for every fix or scenario.
- **Docs:** the README is for non-technical users and tells the story; technical detail goes in `docs/guide.md`. Do not edit `CHANGELOG.md` or the version by hand; see Releases.

## Releases

Releases are automatic (`.github/workflows/release.yml`):

- Write PR titles and commits as [Conventional Commits](https://www.conventionalcommits.org/): `feat:` for a new capability, `fix:` for a bug fix, `docs:`, `test:` or `chore:` for the rest. A breaking change adds `!` (`feat!:`).
- After a `feat:` or `fix:` lands on `main`, release-please opens or updates a `chore(main): release x.y.z` PR that bumps the version and writes the `CHANGELOG.md` entry.
- Merging that PR publishes the version to npm (Trusted Publishing, with provenance) and creates the `vX.Y.Z` tag and GitHub release.
- If a version in `package.json` is ever not on npm, the next push to `main` publishes it.

## License

By contributing you agree that your contribution is licensed under [Apache-2.0](LICENSE).
