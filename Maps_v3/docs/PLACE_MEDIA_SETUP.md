# Place media setup

The feature has two independent paths:

- Community photos are stored permanently in Cloudflare R2, with ownership and file metadata in the separate `place_photos` D1 table. A signed-in photo-only upload never creates or changes a review.
- Google place photos are requested only after a visitor opens a place and only when the Admin toggle is enabled. They are not written to R2 or D1; D1 stores only the stable Google place ID.

Community delivery is also demand-driven. The edge-cached places payload derives
only a `hasImages` boolean from approved D1 rows. Photo descriptors are not
included in the global places/reviews payload; `/api/place-media` reads review
photos and standalone photos for one place only after that place opens. The
browser then lazy-loads each protected `/api/review-image` or
`/api/place-photo` R2 response as it enters view.

## 1. Create the R2 bucket

1. Open Cloudflare Dashboard.
2. Go to **R2 Object Storage** and choose **Create bucket**.
3. Name the production bucket `manarah-media`.
4. Do not enable public access or create a custom domain. Images are served through `/api/review-image`, `/api/place-photo`, `/api/place-preview`, and `/api/place-gallery`, which only expose published media. Google link-preview bytes are stored at `place-previews/{placeId}`. Google gallery photos are stored at `place-gallery/{placeId}/{n}.jpg` in this same bucket. `n` is 1 through 10.
5. For Preview, create a separate bucket such as `manarah-media-preview` so test uploads never enter production storage.

## 2. Bind R2 to the Maps Pages project

1. Open **Workers & Pages → Maps → Settings → Bindings**.
2. Under **R2 bucket bindings**, add a binding named exactly `MEDIA`.
3. Select `manarah-media` for Production.
4. Select the separate preview bucket for Preview.
5. Redeploy Maps after saving the binding.

`wrangler.toml` contains the matching local-development binding. The Pages dashboard remains authoritative for deployed bindings.

## 3. Apply the D1 migration

Apply `migrations/0016_place_media.sql`, `migrations/0018_review_moderation.sql`,
and `migrations/0056_place_photos.sql` to Preview first, then Production. The
last migration adds the independent standalone-photo table. In the Cloudflare
D1 console:

1. Open the database used by the target environment.
2. Open **Console**.
3. Paste the complete migration and choose **Execute**.
4. Confirm that `review_images`, `place_photos`, `place_google_ids`, and
   `reviewer_bans` appear under **Tables**, and that both photo tables contain
   their ownership and visibility columns.

If using Wrangler from the repository root, the equivalent production command is:

```sh
npx wrangler d1 execute halal-finder-db --remote --file Maps_v3/migrations/0016_place_media.sql
npx wrangler d1 execute halal-finder-db --remote --file Maps_v3/migrations/0018_review_moderation.sql
npx wrangler d1 execute halal-finder-db --remote --file Maps_v3/migrations/0056_place_photos.sql
```

Use the preview database name instead for Preview. Never point a preview command at the production database.

## 4. Google Places configuration

No action is needed while Google photos are disabled.

The public non-EEA Places terms currently restrict Places content used with a
non-Google map and do not grant a general 30-day photo-storage exception. This
app uses OpenFreeMap, so keep the toggle off unless Google confirms your account
or written agreement permits this presentation. Buying additional quota by
itself may not change those content terms.

When ready:

1. In Google Cloud Console, enable **Places API (New)** for the project behind `MAPS_API_KEY`.
2. Keep `MAPS_API_KEY` as a Cloudflare secret; never add it to client JavaScript.
3. Restrict the key to the Places API services used by this project and set a budget alert in Google Cloud Billing.
4. In Admin, open **Map settings → Search & discovery**.
5. Turn on **Google place photos** and save.

Turning the setting off stops new Google photo requests immediately. Community photos remain available because they do not use Google.

## Limits and lifecycle

- Three images per review, and three standalone images per signed-in account
  and place.
- Five MB per image.
- Accepted formats: JPEG, PNG, WebP.
- Review image responses are not browser/CDN cached, so review moderation or
  deletion takes effect on the next request. Standalone photos use the same
  private R2 delivery boundary and are independently stored from reviews.
- Deleting a place removes its review-media and standalone-photo objects.

## Fill missing Google gallery photos

`scripts/fill_place_gallery.py` checks production R2 for places below a photo
target, then downloads only the missing Google photos. It stores them at
`place-gallery/{placeId}/{1-10}.jpg` and skips a download when its SHA-256
matches a photo already stored for that place. Google returns at most 10
photos for a place, so that is the highest slot.

Put `MAPS_API_KEY` and `CLOUDFLARE_API_TOKEN` in `Maps_v3/.dev.vars`. Then run:

```sh
python Maps_v3/scripts/fill_place_gallery.py --dry-run
python Maps_v3/scripts/fill_place_gallery.py --target 3 --photo-budget 60
python Maps_v3/scripts/fill_place_gallery.py --weekly --dry-run
```

Keep `--photo-budget` under the unused part of the monthly 1,000 Place Photo
cap. A finished place is recorded in the local temp state file, so rerunning
the same target does not call Google again. Use `--reset-state` after raising
the target. `kot.ITIS` (`cpzakb`) is skipped unless you pass a different
`--skip` list.

The weekly mode is also the GitHub Action. It only considers places with a
Google Maps link, sorts them from the fewest stored photos to the most, and
spends at most 200 Place Photo downloads. The first pass aims for 3 photos.
Leftover budget then adds one more photo per place, and keeps doing that up to
10. The job stores nothing before 1 January 2027. From that Friday it runs
every 7 days. Add `MAPS_API_KEY` as a repository secret before the first real
run. The Cloudflare token is the existing `CLOUDFLARE_DB_BACKUP_API_TOKEN`.

## Refresh link-preview banners locally

`scripts/refresh_place_previews.py` updates every `place-previews/{placeId}`
object from the machine running it. Run it locally so the requests come from
your IP. It reads Maps pages, not the Place Photo API.

```sh
python Maps_v3/scripts/refresh_place_previews.py --dry-run
python Maps_v3/scripts/refresh_place_previews.py
```

Rerun the same command after a rate limit. It skips places already recorded in
the local temp progress file. `--reset-progress` refreshes all of them again.
A place with no stored link preview uses its first gallery photo as the banner
until this script stores the preview.
