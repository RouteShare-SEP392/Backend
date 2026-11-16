# RouteShare Backend Deployment

The RouteShare deployment design uses GitHub Actions to build the Backend, GitHub Container Registry (GHCR) to store private images, and AWS Systems Manager (SSM) to deploy approved releases to EC2. Docker Compose runs the NestJS API, Redis and Nginx. Nginx serves HTTPS, while PostgreSQL/PostGIS and Blob Storage run on Azure.

## Release flow

```mermaid
flowchart LR
    PR["PR to main"] --> CI["GitHub Actions validation"]
    PR --> Main["Merge to main"]
    Push["Push to main"] --> Main
    Main --> Validate["GitHub Actions validation"]
    Validate --> Publish["Build and push eligible release to GHCR"]
    Publish -->|"Commit SHA and image digest"| CD["Deploy job assumes AWS role via OIDC"]
    CD -->|"SendCommand"| SSM["SSM Run Command · RouteShareDeploy"]
    SSM --> Agent["EC2 SSM Agent runs routeshare-deploy"]
    Secrets["Parameter Store SecureString"] --> Agent
    Agent --> Pull["Pull exact GHCR digest and verify revision"]
    Pull --> Ready["Migrate, start Compose stack and check HTTPS"]
    Ready -->|"Command status"| CD
```

1. **Validate the change.** Pull requests targeting `main` run TypeScript checks, the application build and unit tests. CI also verifies the container build when image inputs change.
2. **Publish the release.** A push to `main`, including a PR merge, runs validation again. Changes to application source, dependencies, Docker inputs or build configuration trigger a Linux AMD64 image build and push to GHCR using `GITHUB_TOKEN`. Changes limited to documentation or host deployment files skip image publishing and the SSM deployment. A manual run on `main` can also publish. The image is tagged with the commit SHA, and the publish job passes the registry digest to the deploy job.
3. **Trigger EC2 through SSM.** The deploy job assumes an AWS IAM role via GitHub OIDC and calls `ssm:SendCommand` with the target instance ID, the `RouteShareDeploy` document, `ReleaseCommit` and `ImageDigest`. GitHub Actions records the command ID and waits for the result.
4. **Pull and verify the image.** The SSM Agent invokes `/usr/local/sbin/routeshare-deploy`. The script pulls `ghcr.io/routeshare-sep392/backend@sha256:…` using the digest from the publish job and checks that the image's revision label matches the requested commit. Each deployment targets that specific image.
5. **Start and verify the release.** The script checks Nginx configuration, waits for Redis, runs PostgreSQL migrations with the new API image and starts the Compose stack. Once HTTPS `/health/ready` passes, it records the healthy release for boot recovery. SSM returns the command status to GitHub Actions.

## Security and release controls

- **Runtime secrets.** EC2 uses its instance role to read SecureString values from Parameter Store. The script uses `ghcr-pull` for temporary registry authentication, injects `backend-runtime` as environment variables and mounts Firebase credentials read-only in the API container.
- **Persistent services.** Redis stores queue data on an EBS-backed Docker volume. Nginx serves HTTPS using the certificate and key installed on the host.
- **Host configuration.** EC2 loads Compose and the Nginx template from `/etc/routeshare`. Operators install these files during host setup and update them when infrastructure configuration changes.

See the [configuration checklist](SETUP.md), [CI workflow](../.github/workflows/ci.yml), [deployment workflow](../.github/workflows/deploy.yml) and [SSM document](ssm/RouteShareDeploy.yml).
