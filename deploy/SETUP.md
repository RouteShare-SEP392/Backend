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

Set `VILAO_API_KEY` in Backend runtime to the exact ViLao consumer key whose history Admin should display. The usage endpoints are scoped to that key, including any other clients using the same key. Keep the value server-side.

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

For production wallet top-ups, register `https://<API_DOMAIN>/wallets/payos/collection-webhook` with the production payOS collection channel after applying the proxy template. Replace `<API_DOMAIN>` with the public API hostname and verify that the payOS webhook confirmation succeeds. The backend handling the callback must use the same collection channel and database as the backend that created the payment request. For VietQR Pro, set `PAYOS_COLLECTION_SETTLEMENT_ACCOUNT_NUMBER` in backend runtime to the actual account linked to that collection channel when payOS reports that account in paid order lookups. Keep it as a string to preserve leading zeroes.

Apply the ScheduleWalletTopupChecks migration before upgrading wallet readers and writers. With collection credentials configured, the API checks due linked top-ups directly against payOS and persists retry timing in PostgreSQL. This continues when new top-up creation is disabled. Unlinked creation attempts require reconciliation against the provider before any credit. Mobile clients can read the authenticated owner's `myWalletTopup(id)` after checkout and refresh the wallet when the request reaches `CREDITED`.

Wallet beneficiary verification uses `CASSO_APP_ID` and `CASSO_APP_SECRET` in the backend runtime SecureString. Grant the Casso app `paykit:lookup:read` and apply the VerifyWalletBankBeneficiaries migration before upgrading the API. Drivers verify previously saved destinations through the same lookup and save flow.

Apply ScheduleWalletPayouts before deploying payout code. Configure `PAYOS_PAYOUT_CLIENT_ID`, `PAYOS_PAYOUT_API_KEY` and `PAYOS_PAYOUT_CHECKSUM_KEY` in the backend runtime SecureString. Set `WALLET_PAYOUT_ENABLED` to `true` only for the production release ready to accept withdrawal requests. PostgreSQL stores payout work and retry timing. Existing provider submissions remain eligible for reconciliation when new submissions are disabled. Review unresolved payouts after the automatic submission window closes and match the original withdrawal reference in payOS before making any balance adjustment.

## GitHub and first release

1. In Backend, create the production Actions environment, restrict it to main and configure EC2_INSTANCE_ID and AWS_DEPLOY_ROLE_ARN as environment variables. Protect main and require review of workflow and deploy changes. Add an environment approval rule if deployments need an additional gate.
2. Finish host setup before merging the workflow change. A merge to main that changes build or deploy inputs publishes and deploys the resulting digest in one run. Verify backups and migration compatibility before merging.
3. Check the public /health/ready endpoint and verify the running image. To retry a failed deployment with the same digest, rerun the failed job while its release is current. To rebuild and deploy current main after updating parameters, dispatch RouteShare Backend CI. For migration errors, inspect /var/lib/routeshare/migration.log as an administrator. Revert a bad change through a reviewed PR after confirming database compatibility.

## AI assistant rollout

1. Register [RouteShareDeployAssistant.yml](ssm/RouteShareDeployAssistant.yml) as a Command document named RouteShareDeployAssistant, version 1. Apply the updated policies for the GitHub deployment role and EC2 instance role. Verify the existing GHCR pull credential has read access to the AI-assistant package.
2. Create the SecureString `/routeshare/production/assistant-runtime` using the [assistant runtime example](assistant-runtime-secret.example.json). A custom provider uses `ASSISTANT_BASE_URL` and `API_KEY` in place of `OPENAI_API_KEY`. Set the same production `ASSISTANT_INTERNAL_SECRET` in both runtime parameters. Set `ASSISTANT_INTERPRETER_URL` to `http://ai-assistant:8100` and keep `ASSISTANT_CHAT_ENABLED` set to `false` in Backend until acceptance. Use JSON strings for these values.
3. Install the reviewed assistant files after the Backend stack is running:

```bash
sudo install -m 0644 deploy/assistant.compose.yml /etc/routeshare/assistant.compose.yml
sudo install -m 0755 deploy/deploy-assistant.sh /usr/local/sbin/routeshare-deploy-assistant
sudo install -m 0644 deploy/systemd/routeshare-assistant-restore.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable routeshare-assistant-restore.service
```

4. In Backend Actions, select **Deploy RouteShare to EC2**, dispatch on `main` and supply the full commit SHA and `sha256:…` digest from the successful AI-assistant main CI run. The SSM command checks the revision label and waits for the image health check. The host retains the previous cached image for rollback.
5. From the Backend network, smoke test a Vietnamese prompt that requires the real model using synthetic data. Check API readiness and host resource usage. Set `ASSISTANT_CHAT_ENABLED` to `true`, dispatch **RouteShare Backend CI** to reload runtime settings, then verify chat through GraphQL with a test account.
6. For a chat or provider regression, set the Backend chat flag to `false` and redeploy Backend. To restore an earlier assistant release manually, dispatch the assistant deployment with its previously published commit and digest. A failed health check already attempts to restore the last healthy assistant image and returns failure to Actions. Retain the corresponding digest in GHCR and keep its image cached on EC2 for boot recovery.
