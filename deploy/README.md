# Discover Highworth hosting

Migrated to the Ubuntu Mac mini on 11 December 2026. GitHub remains the source
repository; GitHub Pages is a manually triggered fallback, not production.
A push to main runs website checks but does **not** deploy to the Mac mini.

## Production

- Public URL: https://discoverhighworth.com/
- Host: `srv-macmini`, `10.27.1.218`, Ubuntu; SSH user `dmd`.
- Web root: `/srv/discover-highworth/current`, an atomic symlink into `releases/`.
- nginx config: `/etc/nginx/conf.d/discover-highworth.conf`.
- Cloudflare Tunnel: `servermanager-VLAN1000`, ID
  `4c4d9583-e2e7-433b-be05-ce7038edd403`.
- Tunnel routes: `discoverhighworth.com` and `www.discoverhighworth.com`, both
  `http://127.0.0.1:80`, preserving the incoming Host header.
- Apex DNS: proxied CNAME to
  `4c4d9583-e2e7-433b-be05-ce7038edd403.cfargotunnel.com` (shown as Tunnel in the UI).
- `www` remains a proxied CNAME to the apex; nginx redirects to the apex over HTTPS.
- Cloudflare handles public HTTPS; cloudflared connects out from the server.
  No new router port forwards or database exposure were added.
- Mail MX/SPF/DKIM/DMARC and Google verification records were preserved.

## Publish an update

Run from this checkout on a machine with access to the server's LAN and an
existing authorised SSH identity. Commit and push the intended source first.

```sh
python3 deploy/publish.py --key ~/.ssh/ember_release_ed25519
```

This currently reuses the existing identity already authorised for `dmd` on this
server. No private key is stored here or uploaded. A separately provisioned key
can be supplied using `--key` without changing the scripts.

The publisher validates SEO and filters, packages the sitemap's public pages and
assets, and uploads a new release. It verifies archive checksums, validates nginx,
switches the current symlink, reloads nginx and checks every public file over HTTP.
If activation or verification fails it restores the previous symlink and nginx
configuration. Previous releases are retained. Temporary uploads are retained
under `/tmp/highworth-<release-id>` for troubleshooting; they contain public files.

After publishing, confirm the public HTTPS response's
`X-Discover-Highworth-Release` matches the new release ID, check all sitemap URLs,
and preview navigation, filters and maps. Cloudflare may transform HTML and
robots.txt, so compare exact file checksums at the origin rather than at the edge.
The packager excludes Apple projects, Git metadata, editorial audits, deployment
scripts and templates. To package without publishing:

```sh
python3 deploy/build_public.py /tmp/highworth-package
```

Use a fresh output directory. Its `site/` folder contains only public files.

## Rollback

For a content rollback, republish a known-good committed checkout or atomically
point `/srv/discover-highworth/current` to a previous release and restore that
release's matching nginx configuration from
`/srv/discover-highworth/deployment-records/<release-id>/nginx.conf`. Validate nginx
before reloading.

For hosting rollback, restore the former GitHub Pages apex records:
A `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`;
AAAA `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`,
`2606:50c0:8003::153`; proxied, automatic TTL. Change the tunnel CNAME back to the
first A record, then restore the remaining seven records from
`github-pages-backup.discoverhighworth.com` to the apex. Those seven records were
renamed for recovery rather than deleted. The backup hostname is not a supported
public mirror. `www` continues to alias the apex. Do not change mail records.
The pre-migration DNS zone export was saved locally as
`~/Downloads/discoverhighworth.com.txt` and copied outside the server web root.
GitHub Pages remains configured for fallback; its workflow is manual.

## Database roadmap

This deployment serves the current HTML site. MariaDB already runs on the server,
bound to loopback; no Discover Highworth database, business-owner accounts or
editing backend have been created yet. Build that as an isolated service with
its own database/user, schema migrations, owner verification, moderated edits and
backups. nginx can proxy the backend while retaining today's public page URLs.
