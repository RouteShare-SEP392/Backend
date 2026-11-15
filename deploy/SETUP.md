# Configure RouteShare CD

Use Singapore (ap-southeast-1) for EC2, SSM and Parameter Store. Replace all placeholders in the policy examples before saving them.

## AWS

1. In IAM, create or reuse the GitHub OIDC provider with audience sts.amazonaws.com. Create the GitHub deployment role using [the trust policy](ssm/github-oidc-trust.example.json) and [the permissions policy](ssm/github-deploy-permissions.example.json). Verify the OIDC subject matches the Backend repository's subject format. Save the role ARN.
2. Register [RouteShareDeploy.yml](ssm/RouteShareDeploy.yml) as a Command document named RouteShareDeploy. The workflow explicitly invokes version 1. If you registered a different first version, update the workflow to use the reviewed document version.
3. In **Systems Manager → Parameter Store → Create parameter**, create the three parameters below with type **SecureString**. Use **Standard** when each JSON value is at most 4 KB. Use Advanced for a value over 4 KB and up to 8 KB. Enter values directly on AWS. Set DB_SSL to true and configure Azure PostgreSQL access over TLS.
4. Add [the parameter read policy](ssm/ec2-parameter-permissions.example.json) to the EC2 instance role and replace AWS_ACCOUNT_ID in every ARN. Keep its SSM agent permissions. The explicit deny narrows broader parameter read permissions from AmazonSSMManagedInstanceCore. Use a dedicated EC2 role for this deployment. For a customer-managed KMS key, grant the role kms:Decrypt on that key, scoped to Parameter Store and the parameter encryption contexts.

| Name | SecureString value |
| --- | --- |
| `/routeshare/production/backend-runtime` | [Backend runtime JSON](runtime-secret.example.json) with string values for required settings and enabled providers. |
| `/routeshare/production/firebase` | Firebase service account JSON object. |
| `/routeshare/production/ghcr-pull` | [GHCR JSON](ghcr-secret.example.json) with username and classic PAT with read:packages. |

## EC2

1. Verify Docker Compose, AWS CLI, jq, flock, curl and SSM Agent are installed. Use an agent version that supports SSM ENV_VAR parameter interpolation. Check the instance shows Online.
2. Create /etc/routeshare as root with mode 0700. Copy [host.env.example](host.env.example) to /etc/routeshare/host.env with mode 0600 and fill the API domain. The deployment script reads the three fixed parameter names through the EC2 instance role.
3. Point DNS at the instance. Before the first deployment, issue the certificate for API_DOMAIN. Use a temporary Nginx container on port 80 serving /var/lib/routeshare/acme as its webroot. Run Certbot with `certonly --webroot -w /var/lib/routeshare/acme --cert-name "$domain" -d "$domain"`. Stop the temporary container. Enable Certbot renewal and use a deploy hook to test and reload the Compose proxy after a successful renewal. Verify with a dry run after deploy.
4. Copy the reviewed files listed below to a staging directory on EC2, preserving their paths under `deploy/`. Run these commands from that staging directory:

```bash
sudo install -d -m 0700 /etc/routeshare /etc/routeshare/nginx
sudo install -m 0644 deploy/compose.yml /etc/routeshare/compose.yml
sudo install -m 0644 deploy/nginx/default.conf.template /etc/routeshare/nginx/default.conf.template
sudo install -m 0755 deploy/deploy.sh /usr/local/sbin/routeshare-deploy
sudo install -m 0644 deploy/systemd/routeshare-restore.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable routeshare-restore.service
```

The unit starts on boot and restores the last healthy image using the installed host configuration. The SSM document invokes deployments separately. Install reviewed host configuration changes before deploying an image that depends on them. After changing the Nginx template, validate it and recreate the proxy so it renders the updated template. Backend releases reuse cached Redis and Nginx images. Pull and apply infrastructure image updates during host maintenance.

## GitHub and first release

1. In Backend, create the production Actions environment, restrict it to main and configure EC2_INSTANCE_ID and AWS_DEPLOY_ROLE_ARN as environment variables. Protect main and require review of workflow and deploy changes. Add an environment approval rule if deployments need an additional gate.
2. Finish host setup before merging the workflow change. A merge to main that changes build or deploy inputs publishes and deploys the resulting digest in one run. Verify backups and migration compatibility before merging.
3. Check the public /health/ready endpoint and verify the running image. To retry a failed deployment with the same digest, rerun the failed job while its release is current. To rebuild and deploy current main after updating parameters, dispatch RouteShare Backend CI. For migration errors, inspect /var/lib/routeshare/migration.log as an administrator. Revert a bad change through a reviewed PR after confirming database compatibility.
