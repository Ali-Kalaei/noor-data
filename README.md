# noor-data

Yearly data for the Noor TV prayer-times app, refreshed by GitHub Actions and served by GitHub Pages.

- `data/salat.json`: Masjid AlRasool AlAkram (Houston) monthly timings, from 1god.org.
- `data/events.json`: Iranian calendar events (religious, national, international), from time.ir.
- `tools/update-data.js auto` fetches only what the current year is missing (run weekly by the workflow).
