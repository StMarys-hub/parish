# St. Mary's Website Spotlight Integration (`stmarysyroclt.org`)

This integration lets Vicar / Trustees publish time-bounded announcements (e.g., *Christmas Eve Qurbana @ 7:30 PM*) and event posters (e.g., *New Year's Eve Vigil*) **once** in the Parish App Admin Portal and have them appear automatically on `https://stmarysyroclt.org/` — and **automatically disappear** the exact minute they expire.

## 1. Run the Supabase SQL Migration (One-Time)
Run `supabase/migrations/20261229_website_spotlight.sql` in your Supabase SQL Editor.
This adds the `website_*` columns to `special_notices` and creates the least-privilege public view `public.public_website_notices` (which enforces `now() < website_expires_at` server-side).

## 2. Add the Connector to `stmarysyroclt.org`
1. Copy `parish-website-spotlight.js` to `/assets/js/parish-website-spotlight.js` in the `stmarysyroclt.org` repository.
2. In `index.html`, place the hidden spotlight mount right below `#announcements` (above `#mass-times`):
   ```html
   <section class="spotlight-band" id="parish-website-spotlight" hidden aria-label="Featured Parish Event Poster"></section>
   ```
3. Before `</body>` in `index.html`, configure your public Supabase URL & read-only anon key and load the script:
   ```html
   <script>
     window.ST_MARYS_SPOTLIGHT_CONFIG = {
       supabaseUrl: 'https://<YOUR-PROJECT-REF>.supabase.co',
       supabaseAnonKey: '<YOUR-PUBLIC-ANON-KEY>',
       parishAppUrl: 'https://app.stmarysyroclt.org/'
     };
   </script>
   <script src="/assets/js/parish-website-spotlight.js" defer></script>
   ```

## 3. Publish From Parish App Admin Portal
1. Open **Admin Portal → Special Notices**.
2. Enter your notice headline/details and optionally attach a poster image (JPG/PNG).
3. Check **Also show on Official Website (`stmarysyroclt.org`)**.
4. Pick **Display Style** (`Ticker Text + Featured Poster`, `Featured Poster Spotlight Only`, or `Top Ticker Text Only`).
5. Set **Auto-Remove From Website At** (or tap `+24 Hours` / `End of Weekend` / `+7 Days`) and click **Publish Special Notice**.
