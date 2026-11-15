# RouteShare Backend Deployment

The RouteShare deployment design uses GitHub Actions to build the Backend, GitHub Container Registry (GHCR) to store private images, and AWS Systems Manager (SSM) to deploy approved releases to EC2. Docker Compose runs the NestJS API, Redis and Nginx. Nginx serves HTTPS, while PostgreSQL/PostGIS and Blob Storage run on Azure.

## Release flow

```mermaid
flowchart LR
    A["Merge Backend changes"] --> B["CI tests, builds and publishes to GHCR"]
    B --> D["GitHub Actions sends the published digest to SSM"]
    D --> E["EC2 pulls that exact image"]
    E --> F["Migrate, start services and verify HTTPS"]
    S["SSM Parameter Store SecureString"] --> E
    S --> F
```

A merge to main that changes the build or deployment inputs publishes an image. The same workflow deploys the published digest through SSM and reports the result after the readiness check.

## Security and release controls

- **Release integrity.** GitHub Actions passes the published digest directly to SSM. EC2 checks the image revision against the requested commit and records the healthy release for boot recovery.
- **Separated permissions.** GitHub Actions uses AWS OIDC to invoke the deployment command. EC2 uses its own IAM role to read SecureString parameters from Parameter Store.
- **Runtime configuration.** Backend credentials are supplied when the container starts. Redis persists queue data on EBS, and Nginx is the public HTTPS entry point.
- **Host configuration.** EC2 loads Compose and the Nginx template from `/etc/routeshare`. Operators install these files during host setup and update them when infrastructure configuration changes.

See the [configuration checklist](SETUP.md) and [implementation plan](../docs/superpowers/plans/2026-11-11-ec2-ssm-parameter-store.md).
