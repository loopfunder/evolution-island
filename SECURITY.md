# Security

Evolution Island treats pull requests as untrusted. A `pull_request` workflow uses
trusted code from the base commit, read-only credentials and no secrets. It
inspects the merge commit as data and never checks it out. The gate permits
one new regular UTF-8 creature file in a configured slot. The checker reads the
courses, item spec and existing creatures from the base checkout. The final step
requires an accepted creature verdict.

Only the desk can remove a merged creature, at the project's creator's request.
The gate checks the pull request author's ID against `desk_bot_id` on the base
branch, verifies the head is in this repository on a `desk/remove-<item>`
branch, and verifies that exactly one existing slot file was deleted.

## Private reports

Use GitHub's private vulnerability reporting in the repository's Security tab
or contact the creator, `@msanchezgrice`, directly. Include the file path, the
smallest input you can share privately, the observed behavior and what you
expected.

The reporting scope covers the workflows, checker, registry, viewer and
trusted desk configuration. For a concern with the content or provenance of
an individual published creature, contact the creator through the desk.
