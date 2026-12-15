# Upgrading Firefly III

Firefly Studio is pinned to a Firefly III release in its compose files
(`docker-compose.yml` and `deploy/truenas/docker-compose.example.yml`). A new
release arrives as a pull request.

## What happens when Firefly III releases

1. **Dependabot** (daily, `docker-compose` ecosystem in
   [`.github/dependabot.yml`](../.github/dependabot.yml)) opens one pull request
   that moves both compose files to the new image tag.
2. **The Firefly upgrade workflow**
   ([`.github/workflows/firefly-upgrade.yml`](../.github/workflows/firefly-upgrade.yml),
   every six hours, or run it by hand from the Actions tab) adds the upgrade to
   that pull request:
   - `pnpm spec:update` refreshes the vendored OpenAPI spec and prints which
     operations were added, removed or renamed;
   - `pnpm spec:codegen` regenerates `spec/generated/`;
   - typecheck, lint and the unit tests run against the result;
   - what changed is committed to the branch, and a comment lists the spec diff
     and the check results.
3. **The pull request's checks** run as for any change, including the end-to-end
   run against a real instance of the new Firefly image.
4. **A person reads it and merges.** Nothing merges itself.

## What a person still checks

- Firefly III's release notes. A major version (the workflow says so) can change
  the API.
- If operations were **removed or renamed**, the comment says so. Callers of
  those operations need fixing; the typecheck usually finds them.
- Anything that talks to Firefly outside the spec, which the spec update cannot
  see: the managed-instance sign-up (it drives Firefly's own registration pages,
  see `server/managed-firefly`) and the webhook signature
  (`lib/webhook-signature.ts`).
- Re-test the plan items that say "blocked upstream, re-test after an upgrade".
  The export endpoints turned out to work again that way.

## If the workflow cannot help

The spec comes from `firefly-iii/api-docs`, which can trail a Firefly release by
days. If the spec has no newer version, the workflow says it could not refresh it
and the pull request only changes the image. To do it by hand:

```bash
pnpm spec:update && pnpm spec:codegen && pnpm typecheck && pnpm test
```

## Why a workflow and not Dependabot alone

Dependabot changes the version string and nothing else, and it cannot run a
script. The vendored spec and the generated client are what make an upgrade more
than a new tag, so something has to regenerate them.

It runs on a schedule, not on the pull request. A workflow started by a
Dependabot pull request gets a read-only token, and the usual workaround
(`pull_request_target`) gives write access to a job that checks out the branch.
The scheduled run starts from the default branch with its own token, and
[the script](../.github/scripts/firefly-upgrade.sh) skips any pull request that
changes anything but the two compose files.

## When there is nothing to refresh

The spec comes from `firefly-iii/api-docs`, which trails Firefly releases: on
2026-12-15 the newest spec was 6.5.5 while the image was 6.7.17. Then the pull
request only changes the image, the comment says so, and the end-to-end run
against the new image is the check that counts.
