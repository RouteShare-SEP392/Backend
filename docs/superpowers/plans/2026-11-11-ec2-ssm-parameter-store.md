# RouteShare SSM Deployment and Runtime Secrets Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement inline. Steps use checkbox syntax.

**Goal:** Deploy an approved GHCR digest to EC2 after CI publishes it from protected main and load runtime secrets from SSM Parameter Store.

**Architecture:** GitHub Actions publishes from protected main and passes the build digest directly to an SSM deployment job using AWS OIDC. EC2 verifies the release, reads secrets through its own IAM role and applies the Docker Compose stack.

**Tech Stack:** GitHub Actions, GHCR, AWS IAM, Systems Manager, Parameter Store, Docker Compose, Nginx, Redis and Azure PostgreSQL/PostGIS.

**Spec:** [Deployment README](../../../deploy/README.md)

## Global constraints

- Keep the two existing repositories. The Backend repository owns deployment. Mobile APK CI is independent.
- Trigger deployment after successful image publication on main. Allow a failed deploy job to retry its original digest and allow manual builds from main.
- Keep CI and EC2 credentials separate. Grant EC2 access to named secrets and CI access to the named SSM document on the target instance.
- Deploy a digest. Validate the requested revision against protected main and check the pulled image revision label. Serialize deploys on EC2.
- Exclude runtime secrets from Git, build inputs, logs and command parameters. Keep verified PostgreSQL TLS and preserve the Redis volume.
- Defer EC2 power scheduling. Obtain explicit authorization before publishing or applying infrastructure changes.

## Review focus

- A documentation-only merge skips image publication and deployment (Task 2).
- A stale command or image with the wrong revision cannot update the stack (Task 1).
- An unavailable secret leaves the active stack running and the applied revision intact (Task 3).
- An offline instance or failed healthcheck fails the workflow (Tasks 2 and 4).
- Reboot and secret rotation preserve the approved image and restore the runtime inputs (Tasks 3 and 4).

### Task 1: Define the SSM and release interfaces

- [ ] Create deploy/ssm/RouteShareDeploy.yml and documented IAM policy templates. The custom SSM document accepts ReleaseCommit and ImageDigest, validates them as 40 and 64 lowercase hexadecimal characters respectively and invokes the root-owned host script with quoted arguments. Use SSM environment interpolation with a compatible agent version. Restrict CI to the dedicated document and instance. Scope OIDC trust to the Backend repository and protected deployment environment. Scope EC2 to SSM agent access and designated secret ARNs, including KMS permissions if using a customer-managed key.
- [ ] Verify deploy/deploy.sh accepts the two release parameters and runs once. Fetch protected main, verify the requested commit is in its history and reject stale build or deployment inputs. Pull by digest and check the OCI revision label before modifying services.
- [ ] Test valid, malformed, stale, mismatched and concurrent requests with fixture Git history and stubbed Docker commands. Confirm rejected requests never invoke Docker or read runtime secrets.

### Task 2: Trigger and report deployment from GitHub

- [ ] Call .github/workflows/deploy.yml from the CI workflow after GHCR publish. Validate the output digest and pass it with the main revision to SSM. Use a protected GitHub environment and pin Actions to reviewed commits. Grant contents: read and id-token: write only to the deployment job. Set workflow concurrency for this EC2 and keep the host lock as a second guard.
- [ ] Wait with a bounded deadline for the target invocation. Treat only SSM Success as deployment success. Report command ID, revision, digest and status without dumping stdout or secret-bearing diagnostics. Test a documentation-only merge, a source merge, offline EC2 and a failed job retry.

### Task 3: Load runtime secrets on EC2

- [ ] Define three SecureString parameters under /routeshare/production for Backend runtime configuration, Firebase JSON and GHCR read credentials. Document their JSON schemas and use the EC2 instance role to retrieve decrypted values. Validate required keys and serialize raw Compose env input without shell evaluation. Reject values that cannot be represented safely.
- [ ] Verify deploy/compose.yml and deploy/deploy.sh use candidate runtime files in a restricted directory under /run. Mount only the Firebase credential needed by the non-root API. Use temporary Docker authentication for the GHCR pull and retain the active Firebase mount for the lifetime of that container.
- [ ] Verify the one-shot boot restore unit hydrates runtime files from Parameter Store before starting the last successfully applied release. Keep Redis data on EBS. Retry an approved release manually after updating a parameter and document that environment values are visible to privileged Docker operators.
- [ ] With fixture secrets, verify missing credentials and invalid data stop before changing the active stack. Verify reboot rehydrates the last applied release. Inspect logs and generated artifacts for fixture values that should remain secret.

### Task 4: Bootstrap and accept the release

- [ ] Verify branch protection, CI security checks, SSM connectivity, document version, IAM restrictions, GHCR read access, DNS and Nginx certificates. Verify database backup, TLS and pending migrations on isolated data. Merge an approved change to trigger publication and deployment.
- [ ] On isolated data, run a successful release and confirm the workflow reports the applied digest after HTTPS readiness. Test failed migration, failed readiness and a rollback via a reviewed revert that is compatible with the database. Confirm Redis preserves queued work and notification recovery. Verify secrets can be rotated and reloaded through manual dispatch.
- [ ] Use the deployed HTTPS API to build and test the signed APK on physical devices. Update the deployment README to reflect the verified setup and remove any remaining legacy host-file instructions.
