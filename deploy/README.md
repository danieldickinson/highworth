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

## PostgreSQL opening schedules

PostgreSQL 19 on srv-macmini hosts the `discover_highworth` database. The six Visit pages
read `/api/visit-hours` on production. The PHP-FPM pool runs as `highworth_web`,
authenticates through the local PostgreSQL socket and has SELECT access to
`public.opening_schedule`. Each release includes its PHP endpoint outside the public web root.
The GitHub Pages fallback and local preview use the bundled `assets/js/visit-hours.js`.
If the API is unavailable the live pages also use that snapshot. Both paths apply
the same review deadlines.

Edit schedules in PostgreSQL and refresh the bundled snapshot when publishing changes.
Keep each source URL, checked date, review deadline and exception with its listing.
The schema and one-time import are in `database/schema.sql` and `database/seed.sql`.
The seed reads the original records object exported by Node from visit-hours.js.
Use a transaction for the import. Re-running the seed against existing IDs fails
to protect subsequent edits. The initial PostgreSQL custom-format dump is stored
under `/srv/discover-highworth/backups/initial-schedules.pgcustom`. Restore with
pg_restore into a fresh database with highworth_web already provisioned.

Owner verification and moderated edits are future migrations.

On 11 December 2026 the database was restored and verified on PostgreSQL 19.0
from the official PGDG repository. Cluster `19/main` serves port 5432. The retired PostgreSQL 18 cluster and its
version-specific packages were removed after verifying the pre-upgrade dump.
The custom-format database dump and role backup are in the root-only directory
`/srv/discover-highworth/backups/pre-pg19-Jhp7nXX8/`. Any changes made after
cutover exist on 19. Recovery to version 18 would require reinstalling it and
restoring the backup.

## Venue and business listings

PostgreSQL serves directory entries in the initial HTML response on the six Visit
pages, Local Services, four activity guides, Charities, History, Railway and Council.
The same venue ID is used for shared details, scoped source checks and structured
data. Page placements retain their layout, topic-specific copy and existing filter
keys. The centre and its shop share a venue but keep their previous schedule keys.
The web role can only read the directory. Owner editing is a later stage.

Edit `venue` for a shared name, contact detail, dog policy or default description.
Edit `venue_placement` for a page-specific description. If a placement description
is null it inherits the venue description. Contact and description fragments are
structured text and allowlisted elements. Tokens such as `{{telephone}}` and
`{{telephone_href}}` resolve from shared fields. Keep role-specific contacts,
such as the Forget-Me-Not transport number, labelled in the contact array.
Record each change and its evidence in the same transaction. In `venue_evidence`
retain the claim in `scope`, its source URLs, the actual check date in `checked_on`
and any publication date or qualification in `source_date_note`. A missing check
date means unknown. A link alone is not evidence of a completed review.

Initial import into a database containing the opening schedules (run once):

```sh
python3 database/import_listings.py /tmp/listings.json
python3 database/migration_stream.py /tmp/listings.json | psql -X -v ON_ERROR_STOP=1 -d discover_highworth
```

The extractor needs beautifulsoup4 and the reviewed HTML and JSON files. Running
the import twice fails without overwriting edits. The HTML comments around the
original records mark the slots for the live renderer and preserve a static
snapshot for local previews, GitHub Pages and database outages. Do not rerun the
import on routine releases. The response header `X-Discover-Highworth-Listings`
reports `postgresql` or `snapshot`. The deployer requires database rendering on
every marked page before accepting a release. Restoring a previous site release
leaves the additive directory tables and their contents intact.

## Local content editor

Double-click `Discover Highworth Admin.command` on the authorised Mac while
connected to the Mac mini's network. Keep Terminal open while editing. Closing
the Terminal session stops the local server. Each launch uses a new loopback
port and a temporary browser token. The local Python server calls only the
fixed editor script over SSH. The SSH identity stays on the Mac.

Use Listing for shared details and placement-specific copy. New entries inherit
the layout of their selected neighbour. Clear Published to archive a venue.
Check the opening-day boxes as well as the summary. The filters use the boxes,
date exceptions and review deadline. Check any timetable quoted in the
description when it changes. Sources holds each review and its own date.
Historical imported credits are read-only. Saving applies all tabs together,
rejects conflicting edits and stores the previous record in listing_revision.
The public read-only role cannot read the revision history. Static fallback
files reflect the original launch snapshot and require separate refresh.

The private backend is installed separately from nginx releases. On a fresh
host provision a system user highworth_editor without a shell, run
`admin/schema.sql` once as the database owner after importing venues, and
install `admin/editor.php`, `admin/pages.php`, `admin/maps.php`, `admin/media.php` and `admin/convert_photo.py` root-owned under
`/srv/discover-highworth/editor/`. Copy `database/listings.php`, `database/maps.php`, `database/media.php` and
`database/pages.php` into `/srv/discover-highworth/database/` for previews.
The editor uses local peer authentication. Keep both sets of scripts in sync.
The editor files are excluded from the public package.

## Hosted editor

The published application route on servermanager-VLAN1000 sends
`admin.discoverhighworth.com` to `http://127.0.0.1:8764` on the Mac mini.
The systemd service highworth-admin runs as highworth_editor. It checks a
device-verified passkey and a server-side session before invoking the existing
CLI editor. Sessions expire after 30 minutes idle or eight hours total.
The local launcher remains available for maintenance.

Install the hosted files from admin/ (hosted.py, index.html, editor.css,
editor.js, maps.js, media.js, login.html, login.js, requirements.txt) in
`/srv/discover-highworth/admin` as root. Create a Python venv there named
venv, install requirements.txt and install highworth-admin.service under
/etc/systemd/system. Before starting a fresh instance, create
/var/lib/highworth-admin owned by highworth_editor with mode 0700.
As highworth_editor run `venv/bin/python hosted.py setup` from the service
directory and deliver the single-use output privately to the owner. It
expires after one hour. Issuing a replacement invalidates earlier setup codes.
Registration closes after the first passkey. Preserve the private authentication
database at /var/lib/highworth-admin/auth.sqlite across upgrades and restrict
backup access. Never put setup codes or authentication state in the repository.
Use `venv/bin/python check_login.py` with the hosted files to exercise a
temporary authenticator and a simulated backend. Normal public releases are
independent of the admin service.

## Page content

Use **Pages** at https://admin.discoverhighworth.com/ for the 20 existing
pages. Choose a section or search for a phrase within the page. Use **Shared
site content** for navigation, the footer and Visit filters. Link destinations
and inline text are separate fields. A leading slash works for links from
any page. Choose **Preview** to read the text with live listings, then
**Publish page** to make the changes visible. Leaving without publishing
discards local changes after confirmation. Shared changes require confirmation.

The database is the source of truth for editorial content. Existing layout
blocks can be edited and reordered. New sections support headings, paragraphs
and links and can be removed. The page introduction and credits stay in place.
Listing details, hours and venue evidence are still edited under **Listings**.
Each publication stores the previous sections in content_revision in the same
transaction and checks the document version. Revision recovery requires a
database administrator. Back up the database separately from the code.

On a fresh host, after the directory and admin schemas, take a database dump.
Run the following once as the database owner, first against a disposable copy.

```sh
python3 database/import_pages.py | psql -X -v ON_ERROR_STOP=1 -d discover_highworth
```

The importer derives the initial content and protected layout patterns from
the sitemap and reviewed HTML. Existing tables cause the transaction to fail.
Never reseed on a routine deployment. On the server, before editing an initial
copy called dh_editor_trial, run `php database/check_pages.php` as highworth_web
to compare all pages to the original release. This check assumes the original
20-page sitemap and the Mac mini's current release path.

The public renderer reads sections and venue records in one database snapshot.
`X-Discover-Highworth-Content: postgresql` identifies live HTML. The release HTML
provides the page shell, metadata, scripts and a static outage fallback
(`snapshot`), which can predate admin edits. Scripts, static map snapshots,
site artwork and SEO metadata remain release-managed. To change a protected
layout, migrate its pattern and fields together after testing on a copy.
Routine releases leave all page records intact. Rolling back to a release
from before this migration stops rendering page edits but retains the data.

## Map locations

**Maps** in the portal manages the three public maps. Select a map, search for
a pin or add a location. A location needs a name, source and check date. Use
the map picker or enter the numbers directly. Clear **Published on map** to
archive a record. Previously assigned numbers stay with archived records.
Changes are immediate when saved. Earlier versions are stored in map_revision.
The **Pages** editor manages the surrounding guide and source descriptions.
Review those separately if the evidence or scope of a map changes.

The AED picker uses the July 2026 council map (668 × 939 pixels, top left
origin, separate Sevenhampton inset). The image itself contains printed
symbols. Moving or archiving an interactive pin cannot change that underlying
image. Switching source images requires checking all pixel positions again.
Dog bins and mapped stories use latitude and longitude. Road highlights are
editable arrays of lines of [latitude, longitude] pairs. Unlocated stories
have no point. A story can link to an existing account or have no link.

Enter three words with or without ///, or paste an https://what3words.com/
address. **Check square on what3words** opens the external map. Verify against
the original source. There is no automatic lookup or coordinate conversion.
Save unchecked to keep the address private. To publish, record a source and
date and confirm the square. A cabinet needs council or guardian evidence.
Changing a position or address requires renewed confirmation. Verification
does not indicate device availability. Approximate areas and unlocated
stories cannot carry addresses. Until confirmed, dog bins keep a link to
the recorded pin with its precision warning.

After the pages migration, on a fresh installation run once as database owner.

```sh
python3 database/import_maps.py | psql -X -v ON_ERROR_STOP=1 -d discover_highworth
```

The migration reads the initial snapshots in assets/js. It fails if the tables
already exist. Back up before importing. The web role can only read the
public_map_location view. Its embedded JSON, AED lists and story choices are
rendered together with page content. The public response must include
`X-Discover-Highworth-Maps: postgresql` on all three maps. Deploy the matching
private editor scripts and restart highworth-admin. Keep the passkey store
and virtual environment intact. The bundled JS snapshots preserve static
fallback behaviour and are not refreshed automatically after portal edits.
To test a fresh disposable dh_editor_trial copy with the trial backend
installed under editor-trial, run `python3 admin/check_maps.py` on the server.
This test writes synthetic records only to the disposable database.

## Media library

**Media → Upload** accepts one still JPEG, PNG, WebP or HEIC at a time.
The limits are 20 MiB, 52 megapixels and 16,000 pixels per side. Confirm
permission and give the photo a title, accessible description and credit.
The server applies orientation, strips embedded metadata and stores WebP
copies up to 2048, 800 and 300 pixels on the long edge. Keep originals
separately. The PostgreSQL dump includes all three copies and the credits.

**Pages** can replace or remove photos in their original slots and append
photos to the end of a section. Specific captions and descriptions override
the defaults. **Listings** supports a shared photo wherever the venue
appears. Uploads stay private until a placement is published. Removing the
last visible placement removes access through the public endpoint. Previously
downloaded copies cannot be recalled. Archive unused assets to hide them
from the picker or restore them from the archive. Changes to shared details
affect all uses and the previous metadata is recorded in media_revision.

Existing Wikimedia photographs remain linked to their original sources.
The import uses live page records, deduplicates equivalent source URLs,
retains per-page captions and keeps the council crest and AED map separate.
Editorial references in the page credits remain editable in Pages. Review
these when replacing a photograph.

Install the dedicated converter environment on the server as root. Keep
the converter and PHP files in the private editor directory. The hosted
gateway and the SSH launcher both use that backend.

```sh
python3 -m venv /srv/discover-highworth/photo-venv
/srv/discover-highworth/photo-venv/bin/python -m pip install --only-binary=:all: -r admin/photo-requirements.txt
/srv/discover-highworth/photo-venv/bin/python admin/check_conversion.py
```

Back up first. With the previous schemas installed, run the one-time
`php database/import_media.php --trial` as database owner on an isolated
dh_editor_trial copy. From the server base directory, run
`python3 media-trial/admin/check_media.py` with editor-trial pointing at
the staged admin directory. These checks write only to the trial database.
Run `php database/import_media.php --live` once as database owner for the
reviewed production import. Never reimport on release. Deploy the matching
renderer and /media/ route, update the private editor and hosted files,
then restart highworth-admin. Preserve the passkey store. The web role
can read visible images only. Original static HTML is still the outage
snapshot and does not download library edits.
