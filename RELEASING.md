# Releasing pcnap to npm

The package is publish-ready as-is (`0.1.0`). Publishing is a deliberate,
one-time-claims-the-name step — do it when you're ready, in about five minutes:

## 1. Sanity-check locally

```sh
npm test
node bin/pcnap.js shutdown --in 90m --dry-run      # expect: in 1h 30m · shutdown -h +90 (your OS's form)
npm pack --dry-run                                  # eyeball the file list: bin/, lib/, README, LICENSE, package.json
```

## 2. npm token → GitHub secret (already set up)

The token in `~/npm.token` was published with locally **and** stored as the
repository secret `NPM_TOKEN` (set 2026-12-14 via
`tr -d '[:space:]' < ~/npm.token | gh secret set NPM_TOKEN`), so GitHub
Actions can publish without you. To rotate it later:

```sh
# create an Automation (or granular, publish-allowed) token on npmjs.com, save to ~/npm.token, then:
tr -d '[:space:]' < ~/npm.token | gh secret set NPM_TOKEN --repo authoritydmc/pcnap
gh secret list --repo authoritydmc/pcnap        # lists the name/date only, never the value
```

Never commit the token file, and prefer moving it into a password manager.

CLI alternative (no CI — just this machine):

```sh
npm login        # or: npm adduser — browser/2FA flow; creates an account if needed
npm whoami       # should print your npm username (it is NOT logged in by default on a fresh machine)
```

Notes:
- The name **`pcnap`** was verified free on the npm registry when this repo
  was created. npm names are first-come-first-served — publish soon to claim it.

## 3. Publish

Option A — from your machine:

```sh
npm version 0.1.0          # if bumping; or skip if package.json already says the target version
git push origin main --follow-tags
npm publish --access public
```

Option B — via GitHub (auto-publish CI/CD, uses the `NPM_TOKEN` secret):
create a GitHub Release, push a matching `v<version>` tag, or run the
`Publish` workflow manually (`gh workflow run publish.yml`). It runs the
tests, checks whether that version is already on npm (skips cleanly if so),
and publishes with provenance. That's the normal path for every release
after the first:

```sh
npm version patch        # bumps package.json + commits + tags v0.x.y
git push origin main --follow-tags
# → CI publishes pcnap@0.x.y automatically; watch: gh run list --workflow publish.yml
```

## 4. Verify the published package (clean directory!)

```sh
mkdir -p /tmp/pcnap-check && cd /tmp/pcnap-check
npx pcnap shutdown --in 90m --dry-run     # must print the plan, run nothing
npx pcnap --version
```

## 5. Aftercare

- [ ] Move the CHANGELOG `[Unreleased]` section under the version heading with the release date.
- [ ] Tweet/post the `npx pcnap …` one-liner somewhere; the README badges go live automatically.
- [ ] Future releases: bump, `npm publish`, push tag. That's the whole ritual.
