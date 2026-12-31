# DisFAP Mumbai research pilot

Run from the repository root with Node 24. Both interfaces are private to the operator computer. Use test accounts only. The pilot does not transfer third-party accounts or provide MFA.

## Desktop applications

The existing aws:writer command seeds LibreOffice Writer, Calc, Impress, Draw, GIMP and Krita. The writer- tag prefix remains for fleet compatibility. New desktop listings use a generated Linux login per session. Existing Writer listing credentials are ignored for login. Review and retire old stored credentials separately. The pilot checks existing listings by display name, so check for manual name collisions before seeding.

Run npm run build, then npm run aws:writer -- --check for a read-only EC2 fleet and RDP check. It exits before database migration, firewall changes or launch. Remove stale RDP rules through an authorized administrator. The current broker IPv4 /32 must be the only source on TCP 3389. Keep the pilot private. See the [release gates](../workspace-audit.md).

Use the existing demo setup in [demo-evaluation.md](demo-evaluation.md). This launcher expects the Mumbai launch template and network settings in .env, an AWS CLI profile called disfap, and the existing Docker containers disfap-postgres and disfap-guacd with loopback port bindings. Use the local demo Postgres image with the disfap role. The launcher migrates and seeds a separate disfap_aws_pilot database.

1. Run `aws sso login --profile disfap` when needed.
2. Run `npm run build` after code changes. Run `npm run aws:writer` to start the catalog. No VM starts on boot.
3. Open http://localhost:5173 and choose **Explore software → LibreOffice Writer → Open**. The local demo uses separate renter and owner identities automatically. **List software** opens the demo owner form. Marketplace sign-in is used for agents and screenings. Preview mode disables launches if the current broker IPv4 cannot connect.
4. To explicitly add a persistent TCP 3389 rule for the current public IPv4 only, stop the preview and run `npm run aws:writer -- --allow-my-ip`. This affects all instances using the demo security group. The demo role cannot remove the rule. Have an administrator revoke it after the test. Never widen the rule to the internet.
5. Choose one hour and click **Start AWS session**. This starts billable EC2 compute, encrypted gp3 storage and a public IPv4 address. The listing price is test data. First boot installs the selected desktop application. Use disposable work only. Test each app separately and confirm termination before starting another. End the session before shutting down the broker.
6. Verify termination in EC2 in Mumbai. Filter by tag dfap:session_id beginning with writer-. The guest poweroff timer and broker reaper are backups. Neither is a guaranteed spending cap. If a pilot VM remains, review it in EC2 before restarting. The original general-purpose broker manages a wider fleet, so keep it separate.

## Integrated screening

Start the unified marketplace with `npm run aws:writer -- --screen "path/to/clip.mp4"` to include an operator-owned test video. Select **Streaming**, sign in, then choose **Start free screening**. Port 4173 serves the marketplace API and redirects browser visits to port 5173. Stop standalone servers before starting this mode. The development identities are local to the computer. Keep these APIs off public networks.

## Standalone video

Run `npm run aws:screen -- "path/to/clip.mp4"` for an operator-owned MP4 up to 32 MiB. This attempts to create a private temporary S3 bucket in Mumbai and upload the clip. The operator needs CreateBucket, PutObject, GetObject, DeleteObject and DeleteBucket permissions for that pilot bucket. If AWS denies bucket creation, the launcher uses local playback. To avoid any AWS call, set DISFAP_SCREENING_FILE and run `npm run local`.

Open http://127.0.0.1:4173, sign in and select Streaming. One viewer can start or resume a screening for up to 60 minutes. End screening revokes future requests. Already delivered media may be saved. The pilot process closes after 65 minutes from startup. Ctrl+C requests early cleanup. If interrupted forcibly, check S3 for the printed bucket name and remove the test object and bucket. S3 storage, requests and transfer can incur charges.

Run `node scripts/test-aws-screening.mjs` to exercise the S3 adapter against a local test server without AWS credentials.

## Owner view and session limits

Visit [Owner dashboard](http://localhost:5173/#owner) in a separate tab. The dashboard shows active sessions, the latest 50 completed attempts, setup time, and metered seconds. Use **End session** to request teardown and verify the instance state in EC2. These figures are application records, not AWS invoices. The development adapter lets anyone at this local interface select the demo owner identity. Do not publish the pilot or forward its ports.

The pilot checks startup every five seconds. It requests teardown after eight minutes without readiness and limits workspaces to one hour from the original request. Keep the local broker running until shutdown is confirmed. If the API is offline or AWS credentials expire, the guest shutdown timer is a backup and can fail if boot is incomplete. New integrated marketplace logins and test screenings last one hour each. Partner passes retain the provider's configured duration.
