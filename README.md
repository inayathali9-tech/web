# BrandBoost Studio website

A 7-page React + Vite website with real, separate URLs:

| Route | Page |
|---|---|
| `/` | Home |
| `/services` | Services |
| `/solutions` | Digital Solutions |
| `/work` | Our Work |
| `/about` | About |
| `/process` | Our Process |
| `/contact` | Contact and project enquiry |

Tech: React 18, Vite 5, React Router 6, Lucide icons, plain modern CSS. No backend, no paid services.

## Run it on your computer

1. Install Node.js 18 or newer from https://nodejs.org (the "LTS" version).
2. Open a terminal in this folder and run:

```bash
npm install
cp .env.example .env     # on Windows: copy .env.example .env
npm run dev
```

3. Open the address it prints (usually http://localhost:5173).

To make the production version: `npm run build`. To test it locally: `npm run preview`.

## Before you publish: 5 things to set up

### 1. Make the contact form deliver to you (required)

The form is wired to a real destination, but you must supply it. Without this, the form falls back to opening WhatsApp or your email app instead (it never pretends to send).

1. Create a free account at https://formspree.io and make a new form.
2. Copy its endpoint (looks like `https://formspree.io/f/abcdwxyz`).
3. Put it in `.env` as `VITE_FORM_ENDPOINT=...`

Formspree's free plan has a monthly submission limit. Check their current limits before relying on it.

### 2. Add your WhatsApp number and contact details

In `.env`: `VITE_WHATSAPP_NUMBER` (digits only, with country code, e.g. `919876543210`), plus optional `VITE_CONTACT_EMAIL`, `VITE_CONTACT_PHONE`, `VITE_LOCATION`. Anything left blank is hidden. Nothing is invented.

### 3. Add your real logo

Put your logo file at `public/logo.png` (use the exact file, do not redraw it). Until then, a plain text wordmark shows. To use a different file name or format, edit `LOGO_SRC` in `src/components/Logo.jsx`.

Also replace `public/favicon.svg` and `public/og-image.png` (1200x630) with versions made from your logo. The current ones are simple placeholders.

### 4. Check the status labels on the Solutions page

Open `src/data/solutions.js`. Each solution has a `status` of `Concept`, `In development` or `Available`, and it is shown publicly. I set conservative defaults because I do not know what you have actually launched. Change them to match reality. Do not mark something `Available` until it is built and working.

### 5. Add real projects

Open `src/data/projects.js`. The Work page currently shows clearly labelled "Case study coming soon" slots, with no invented clients. Add real projects to the `projects` array (the file explains the format) and put screenshots in `public/work/`. Slots are replaced automatically per category.

Also set `VITE_SITE_URL` in `.env` to your live address so canonical links and the sitemap work.

## Where things are

```
src/
  config/site.js      brand details, contact channels, nav items
  data/               services, solutions, projects, process content
  components/         Header, Footer, Button, cards, CTASection, ContactForm, ...
  pages/              the seven pages + 404
  hooks/useSEO.js     per-page title, description, social tags
  styles/global.css   all styling; colours and fonts are at the top (:root)
```

To change the look, edit the colour and font variables at the top of `src/styles/global.css`.

## Deploying for free

Any static host works. Build command: `npm run build`. Output folder: `dist`.

- **Netlify / Cloudflare Pages**: connect the repo or drag the `dist` folder. `public/_redirects` is included so direct links like `/services` work.
- **Vercel**: import the repo. `vercel.json` is included for the same reason.
- Add the `.env` values in the host's "environment variables" settings (they must be set at build time).

## Known limitations

- Page titles and descriptions are set in the browser. Google reads these fine, but some social-media link previews only read the static tags in `index.html`, so shared links may show the home page preview. Fixing that needs pre-rendering, which was left out to avoid extra dependencies.
- The project was written and syntax-checked but not run in a browser, because package installation was unavailable where it was built. Run it once locally and look through every page before publishing.
