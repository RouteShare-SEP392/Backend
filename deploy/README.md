# RouteShare Backend Deployment

The RouteShare deployment design uses GitHub Actions to build the Backend, GitHub Container Registry (GHCR) to store private images, and AWS Systems Manager (SSM) to deploy approved releases to EC2. Docker Compose runs the NestJS API, Redis and Nginx. Nginx serves HTTPS, while PostgreSQL/PostGIS and Blob Storage run on Azure.

## Release flow

```mermaid
flowchart LR
    A["Merge Backend changes"] --> B["CI tests, builds and publishes to GHCR"]
    B --> C["Review PR to promote an image digest"]
    C --> D["GitHub Actions triggers SSM"]
    D --> E["EC2 pulls the approved image"]
    E --> F["Migrate, start services and verify HTTPS"]
    S["SSM Parameter Store SecureString"] --> E
    S --> F
```

A source merge produces an image. A separate PR updates `deploy/release.env` with the digest approved for deployment. The manifest change triggers CD, and GitHub Actions reports the SSM command result after the readiness check.

## Security and release controls

- **Release integrity.** Git records the approved digest. EC2 deploys that exact image, and a reviewed manifest change can restore a compatible release.
- **Separated permissions.** GitHub Actions uses AWS OIDC to invoke the deployment command. EC2 uses its own IAM role to read SecureString parameters from Parameter Store.
- **Runtime configuration.** Backend credentials are supplied when the container starts. Redis persists queue data on EBS, and Nginx is the public HTTPS entry point.

See the [configuration checklist](SETUP.md) and [implementation plan](../docs/superpowers/plans/2026-11-11-ec2-ssm-parameter-store.md).
