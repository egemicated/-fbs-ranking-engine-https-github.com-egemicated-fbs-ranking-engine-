# Operation Independence runbook

GitHub Actions runs the routine data updates for The Games Decide. Render publishes the static site from `main` after the Engine checks for that exact revision pass. The four retired Codex schedules stay paused while GitHub scheduling is enabled. Forge’s editorial ballots retain their separate, manually initiated authoring and review process.

## Activate and verify

1. Confirm the repository Actions variable `CLOUD_REFRESH_ENABLED` is absent or `false`. Record the current `main` commit, live Render deployment, basketball publication, and sealed cache key. Verify `BASKETBALL_REFRESH_ENABLED`, the required secret names, recent successful cache decryption, and the unmetered shared-quota preflight.
2. Confirm there are no active or queued production updaters. Merge the reviewed PR only after the Engine checks pass for its current head. Follow the resulting `main` Engine and CFP selection runs independently. Verify the exact checked revision is live on Render and compare the CFP field with the official bracket.
3. Set `CLOUD_REFRESH_ENABLED` to `true`. Record the activation time in UTC and Mountain Time. Follow the first guarded football refresh, basketball refresh and both poll families. Record the workflow and deployment IDs, public publication timestamps, and metered request evidence. Follow player stats and availability as separate runs.
4. For a controlled catch-up, check publication timestamps and recent runs immediately before dispatch. Use the existing guarded modes. Wait for the outcome before dispatching another data acquisition. When a dispatch response is ambiguous, reconcile the run history before retrying. A pending Render deployment does not justify repeating a provider fetch.

## Seven-day operational validation

Use seven consecutive 24-hour periods beginning at verified activation. Inspect GitHub runs triggered by `schedule` and their child runs without manually recreating a missing scheduled run as evidence of unattended execution. Record each expected slot and its outcome, including current-data and duplicate skips. Confirm quota reserve, forecasts preserved under existing game IDs, transaction-safe settlement, failed-source retention, automatic deployment, and desktop and mobile operation. Capture the first and last checked public snapshots. Record guard skips and coverage gaps with the actual workflow outcome. If a necessary observation is missing, continue monitoring until the evidence supports certification. Send the integrated evidence for Ledger’s independent review before declaring completion.

## Roll back

1. Set `CLOUD_REFRESH_ENABLED` to `false` and confirm the saved value. Inspect the production workflows for already-queued or running children. Cancel superseded runs where safe and account for data already committed or sent to the contest backend. Check for a pending Render deployment from each child that reached `main`.
2. Retain the sealed basketball Actions caches, the last coherent publication, the history of predictions and poll editions, and the current account database. If bad content reached production, restore the last valid public artifacts with a reviewed GitHub change through the exact-revision Engine gate. For an urgent static rollback, choose the last known-good deployment in the Render dashboard and verify the new rollback deployment is live. A dashboard rollback disables auto-deploy. Restore the normal deployment setting after the corrected revision passes checks. A static rollback leaves contest and account database writes in place. Reconcile any affected contest result with verified source evidence and the protected synchronization workflow.
3. Verify the live routes and public timestamps. Resume exactly one scheduler only after the cause is resolved and the relevant guards are verified. Use the existing paused local schedules as an explicit fallback only with the cloud scheduler disabled and its children settled.

Production uses the Render static service `srv-dbn9jqc9v7es73c4ql2g` and the existing Supabase contest backend. The static service waits for exact-revision Engine evidence before switching traffic. The Data Status page reports the cutoffs of saved public artifacts. Use GitHub and Render for execution and deployment health.
