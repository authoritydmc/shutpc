# Releasing shutpc to npm

The package is publish-ready. Publishing is the one-time step that claims the
name; after that, releases are fully automated through CI.

> Naming history: the first candidate name, `pcnap`, was **rejected by npm at
> publish time** as too similar to the existing `p-map` package (403) — even
> though the name itself was unregistered. The published name is therefore
> **`shutpc`**, with every other candidate (`napnow`, `pcnap`, `shtudown`, …)
> shipped as a command alias (see `bin` in `package.json`).
> Fallbacks if `shutpc` is ever guard-rejected: `napnow`, then the scoped
> `@authoritydmc/shutpc` (or `@authoritydmc/pcnap`).

## 1. Sanity-check locally

```sh
npm test
node bin/pcnap.js shutdown --in 90m --dry-run      # expect: in 1h 30m · the OS command for this platform
node bin/pcnap.js doctor                            # tools + logind capabilities on this machine
npm pack --dry-run                                  # eyeball the file list: bin/, lib/, README, LICENSE, package.json
```

## 2. npm token → GitHub secret (already set up)

The token in `~/npm.token` authenticates as the `authoritydmc` npm user and
is stored as the repository secret **`NPM_TOKEN`** (encrypted; set via
`tr -d '[:space:]' < ~/npm.token | gh secret set NPM_TOKEN`), so GitHub
Actions can publish without you. The token file itself lives outside the
repo, is gitignored (`*.token`, `.npmrc`, …), and should also be kept in a
password manager. To rotate it later:

```sh
# create an Automation (or granular, publish-allowed) token on npmjs.com, save to ~/npm.token, then:
chmod 600 ~/npm.token
tr -d '[:space:]' < ~/npm.token | gh secret set NPM_TOKEN --repo authoritydmc/shutpc
gh secret list --repo authoritydmc/shutpc        # lists name/date only, never the value
```

Never commit the token file or print the token. Manual one-off publishing
from this machine also works with a temporary npmrc that interpolates the
env var — see git history of this file for the pattern; never write the
literal token into any tracked file.

## 3. Publish

Normal path (auto-publish CI/CD, uses the `NPM_TOKEN` secret): bump the
version, push with tags, and the `Publish` workflow tests, checks whether
that version is already on npm (skips cleanly if so), and publishes with
provenance.

```sh
npm version patch        # or minor/major — bumps package.json, commits, tags v0.x.y
git push origin main --follow-tags
gh run list --workflow publish.yml               # watch the auto-publish
```

Manual dispatch also works at any time: `gh workflow run publish.yml`
(publishes whatever version is in `package.json` if it isn't on npm yet).

One-off manual fallback:

```sh
NPM_TOKEN="$(tr -d '[:space:]' < ~/npm.token)" NPM_CONFIG_USERCONFIG=/tmp/npmrc npm publish --access public
# where /tmp/npmrc contains one line: //registry.npmjs.org/:_authToken=${NPM_TOKEN}
```

### Staged publishing — one 2FA approval per release

npm currently stages publishes made with bypass-2FA tokens (and any first
publish of a new package): the registry shows a public `0.0.0-stage`
placeholder while the real version waits for a maintainer approval with
2FA. CI therefore auto-*stages*; going live takes one human approval:

- Web: https://www.npmjs.com/package/shutpc → **Staged Packages** tab →
  review → **Approve** → enter your 2FA code.
- CLI (npm ≥ 11.15, interactive terminal): `npx -y npm@latest stage list`
  then `npx -y npm@latest stage approve <stage-id> --otp <code>`
  (stage list/approve need your 2FA-enabled session; the CI token alone
  cannot approve — that is the point of staged publishing).

Until approval, `npm view shutpc@<version>` 404s and `npx shutpc` gets only
the placeholder. Don't re-dispatch the Publish workflow for the same
version before approval — the staged version already occupies that semver.
After approval, verify with step 4 (it usually takes seconds to a minute).

## One repo, one name — structure decision

**Decision (2026-12-14): keep a single monorepo (`authoritydmc/shutpc`) and a
single package name (`shutpc`) on npm, PyPI and crates.io.** Revisit only if
per-language contributor bases or release cadences actually diverge.

- Fixes land in all three implementations atomically (e.g. the Windows awake
  bug had to be fixed in JS, Python and Rust in the same pass — separate
  repos risk one port silently lagging).
- One name everywhere (`npx shutpc`, `pipx install shutpc`,
  `cargo install shutpc`) is easier to remember and document than a
  different name per registry.
- `pcnap` etc. are unavailable *as npm package names* (npm rejected `pcnap`
  as too similar to `p-map`) but they ship as **command aliases in every
  build** (`pcnap`, `napnow`, `shtudown`, `byeputer`, `shutdown-cli`,
  `poweroff-cli`, `nap`), so users can type whichever name they prefer
  after installing once. `pcnap` is currently free on PyPI/crates.io;
  renaming the published PyPI/crates packages now would orphan the existing
  `shutpc` releases there for marginal gain.
- The man page, logo, README and release ritual stay in one place.

## Multi-ecosystem releases (npm + PyPI + crates.io)

All three builds share this repo and must move in lockstep versions:
`package.json` (npm), `python/pyproject.toml` + `python/src/shutpc/__init__.py`
`__version__` (PyPI), `rust/Cargo.toml` + `rust/src/lib.rs` `VERSION` (crates).
Bump all of them to the same version before tagging. Also bump the Homebrew
tap formula (`authoritydmc/homebrew-shutpc` `Formula/shutpc.rb` and
`packaging/homebrew/shutpc.rb` here) `url`/`sha256` to the new tag.

- **npm** — automatic via the `Publish` workflow on `v*` tags (step 3 above).
  First published as 0.1.0, latest 0.3.4 at time of writing.
- **PyPI** — `shutpc` 0.3.2 first published by token upload (`twine`).
  `PYPI_API_TOKEN` repo secret is set; future releases run the
  `Publish Python` workflow (manual dispatch or GitHub Release), which tests
  and uploads `python/dist/*`. Note: PyPI rejects invalid trove classifiers
  with a bare 400 — keep classifiers to the valid list.
- **crates.io** — `shutpc` 0.3.2 first published by `cargo publish`.
  `CARGO_REGISTRY_TOKEN` repo secret is set; the `Publish Rust` workflow
  (manual/release) publishes when the secret is present and skips cleanly
  when it is not. Crates.io limits: max 5 keywords, description required.

## 4. Verify the published package (clean directory!)

```sh
mkdir -p /tmp/shutpc-check && cd /tmp/shutpc-check
npx shutpc shutdown --in 90m --dry-run     # must print the plan, run nothing
npx shutpc --version
npm install -g --prefix /tmp/shutpc-check/prefix shutpc   # optional: verify every alias bin
/tmp/shutpc-check/prefix/bin/napnow --version && /tmp/shutpc-check/prefix/bin/pcnap --version
```

## 5. Aftercare

- [ ] Move the CHANGELOG `[Unreleased]` section under the version heading with the release date.
- [ ] Tweet/post the `npx shutpc …` one-liner somewhere; the README badges go live automatically.
- [ ] Future releases: bump, push tag — that's the whole ritual.
