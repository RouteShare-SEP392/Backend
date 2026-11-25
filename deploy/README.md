# RouteShare Backend Deployment

The RouteShare deployment design uses GitHub Actions to build the Backend, GitHub Container Registry (GHCR) to store private images, and AWS Systems Manager (SSM) to deploy approved releases to EC2. Docker Compose runs the NestJS API, Redis and Nginx. Nginx serves HTTPS, while PostgreSQL/PostGIS and Blob Storage run on Azure.

## Release flow

```mermaid
flowchart TD
    PR["PR targeting main"] --> PRJobs
    Main["Push or merge to main"] --> Validate

    subgraph Actions["GitHub Actions · ci.yml"]
        PRJobs["validate and verify-image<br/>Checks and conditional container build"]
        Validate["validate<br/>TypeScript, build and unit tests"]
        Publish["publish<br/>Build and push image to GHCR"]
        CD["deploy · deploy.yml<br/>Assume AWS role via OIDC"]
        Validate -->|"Image inputs changed"| Publish
        Publish -->|"Published digest"| CD
    end

    CD -->|"SendCommand · instance ID, commit SHA and digest"| SSM
    SSM["AWS Systems Manager<br/>Run Command · RouteShareDeploy"] --> Agent

    subgraph Server["EC2"]
        Agent["SSM Agent calls routeshare-deploy"]
        Agent --> Pull["Read Parameter Store secrets<br/>Pull exact digest and verify revision"]
        Pull --> Ready["Run migrations, start Compose<br/>Check HTTPS /health/ready"]
    end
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

## AI assistant

The AI-assistant repository publishes a private GHCR image from main. The Backend deployment workflow accepts its commit and digest through a manual dispatch on Backend main. EC2 runs FastAPI in a separate Compose project on the existing Backend Docker network. An assistant deployment shares the host deployment lock and updates only the assistant service. A failed readiness check restores the previous healthy assistant image, and a boot unit restores the saved digest after Backend startup. See the [assistant setup and rollout](SETUP.md#ai-assistant-rollout).
