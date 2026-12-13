# Releasing pcnap to npm

The package is publish-ready as-is (`0.1.0`). Publishing is a deliberate,
one-time-claims-the-name step — do it when you're ready, in about five minutes:

## 1. Sanity-check locally

```sh
npm test
node bin/pcnap.js shutdown --in 90m --dry-run      # expect: in 1h 30m · shutdown -h +90 (your OS's form)
npm pack --dry-run                                  # eyeball the file list: bin/, lib/, README, LICENSE, package.json
```

## 2. Log in to npm (once per machine)

```sh
npm login        # or: npm adduser — browser/2FA flow; creates an account if needed
npm whoami       # should print your npm username (it is NOT logged in by default on a fresh machine)
```

Notes:
- The name **`pcnap`** was verified free on the npm registry when this repo
  was created. npm names are first-come-first-served — publish soon to claim it.
- To publish from GitHub Actions instead, either add an `NPM_TOKEN` repo
  secret (npm → Access Tokens → Automation token; the release workflow in
  `.github/workflows/publish.yml` uses it, with provenance), or configure
  npm Trusted Publishing for this repo/workflow on npmjs.com.

## 3. Publish

Option A — from your machine:

```sh
npm version 0.1.0          # if bumping; or skip if package.json already says the target version
git push origin main --follow-tags
npm publish --access public
```

Option B — via GitHub: create a GitHub Release tagged `v0.1.0`; the
`Publish` workflow runs tests and publishes with provenance automatically.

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
