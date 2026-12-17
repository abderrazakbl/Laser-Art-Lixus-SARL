# Laser ART Lixus — website

A lightweight Python-served website with a static HTML/CSS/JS front end for a CNC metal workshop.

- **Home** (`index.html`): hero with an animated laser cut, services, featured products, how it works, an **animated reviews banner** and the materials list.
- **Catalogue** (`catalogue.html`): search, category filter and sort.
- **Product configurator** (`product.html?id=…`): material, thickness, dimensions, custom text, bending, tapping, finish/colour, deburring and quantity, with a **live price**, quantity discounts and a price breakdown → **Order on WhatsApp**.
- **Quote wizard** (`devis.html`): service → drawing (files / description) → configuration with an estimate → contact details → summary → **Send on WhatsApp**.
- **No-CAD part sketcher** (in the quote wizard, "I don't have a plan"): draw a rectangle or free outline, place holes and bend lines, optionally trace over a reference image/PDF, then generate a draft DXF that is uploaded and attached to the quote. The client must re-attach the DXF after any change before continuing.
- **Quote tracking** (`suivi.html?ref=…`): clients enter their `DEV-…` reference to see the status the workshop set in the admin panel.
- **Contact** (`contact.html`): contact details, a form that sends to WhatsApp, and a map.
- **French / English / Arabic** (the Arabic version is right-to-left). The language is saved in the browser; you can force it with `?lang=ar`.
- **Dark / light appearance**: switch from the header; the selected theme is saved in the browser.
- **CAD preview and automatic detection** in the quote wizard (runs in the browser):
  - **DXF**: size, cut length (arcs and bulged polylines included), holes / inner cut-outs (closed entities and chains of lines/arcs), bends (lines on layers such as `BEND`, `BEND_UP`, `PLI`, `FOLD`; collinear segments count once) and probable tapped holes (thread layers such as `TAP`/`TARAUD`, the 3/4-circle thread symbol around a drill circle, or a standard tap-drill diameter: M3 = 2.5, M4 = 3.3, M5 = 4.2, M6 = 5.0, M8 = 6.8, M10 = 8.5, M12 = 10.2). Dimension, text, title-block and engraving layers are ignored.
  - **STEP/STP**: rotatable 3D view, plus sheet thickness (selected automatically when the material offers it), holes, cut length, bends with their angles, and probable tapped holes, read from the exact B-rep faces of the file.
  - Detected values are marked "détecté · à vérifier"; the client must confirm them before continuing.
- **Admin panel** (`/admin.html`, password-protected): pricing variables, cut rates, material and finish costs, minimum metal purchase, degressive quantity discounts and each product's price multiplier; customer files (download / delete); quote requests and their production status (shown to the client on the tracking page).
- **Private file retention**: uploaded plans receive an `LAL-...` reference, remain outside the public web root, and are automatically deleted after 15 days.
- **No online payment**: every order or quote opens WhatsApp with the full message already written in.

## Where to edit things

| What | File |
|---|---|
| WhatsApp number, phone, email, address, hours, map, currency, stats, **reviews** | `data/site.json` |
| **Products**, categories, services, materials, finishes, colours, **pricing** | `data/products.json` |
| Interface text (FR/EN/AR) | `js/i18n.js` |
| Design (colours, fonts) | `css/style.css` (variables at the top) |
| Server, protected admin API, private uploads and automatic expiry | `server.py` |
| Local start script (generates the admin password) | `start-server.bat` / `start-server.ps1` |
| Test hosting config (Render) | `render.yaml` |

### WhatsApp number
`data/site.json` → `"whatsapp"`: international format, **no `+`, no spaces, no leading 0**. Current value: `212603515636`.

### Adding a product
Add an object to `products` in `data/products.json`:

```json
{
  "id": "my-product",                    // unique, used in the URL
  "category": "industrie",               // id of a category
  "shape": "plate",                      // drawing used if there is no image: plate | bracket | flange | sign | panel | shelf | box | letters | grate | table | lamp | rack | tray | frame | stand
  "image": "images/my-product.jpg",      // optional: a real photo (replaces the drawing)
  "featured": true,                      // shown on the home page
  "name":  { "fr": "...", "en": "...", "ar": "..." },
  "short": { "fr": "...", "en": "...", "ar": "..." },
  "desc":  { "fr": "...", "en": "...", "ar": "..." },
  "materials": ["acier", "inox304"],     // material ids allowed
  "defaults": { "material": "acier", "thickness": 3, "w": 200, "h": 100 },
  "dims": { "editable": true, "min": 20, "max": 1000, "square": false }, // square: true = a single diameter
  "complexity": 1.3,   // cut-length multiplier (1 = simple rectangle, 10+ = very detailed pattern)
  "holes": 4,          // holes / inner cut-outs
  "bends": 1,          // number of bends (0 = no bending option)
  "threads": 0,        // tapped holes by default
  "allowThread": true, // show the tapping option
  "customText": false, // text field (signs, letters)
  "leadTime": "3-5",   // working days
  "inspiration": ["https://www.pinterest.com/search/pins/?q=..."] // optional: "See examples" links on the product page
}
```
(Remove the `//` comments: JSON does not allow them.)

### How prices are calculated (`pricing` in products.json)
Price per part = material (weight × price/kg) + cutting (cut length × rate for the thickness × material factor) + holes + bends + tapping + finish (dm², both sides) + deburring.
Minimum metal purchase (per order line, shared between the parts): the material charged is never below the heavier of `minPurchaseKg` (20 kg) and one `minSheet` (500 × 1000 mm) at the material's price/kg, nor below the fixed amount for that thickness in `minMaterialByThickness` (e.g. 4 mm → 400). All editable in the admin page.
Total = price per part × quantity − quantity discount + machine setup (`setupCost`, once per order).
The quantity discount is degressive: the `discounts` tiers are points of a curve starting at 1 part = 0 %, and the rate grows smoothly (log scale) between two tiers, so every extra part lowers the unit price. It applies to cutting and operations only, never to the material. The product page shows a price-by-quantity table.
Every value is in the currency set in `site.json` (`currency`). **The values provided are examples: change them to match your real prices.**

## Running the site locally
Use the Python app server (plain `python -m http.server` does not provide the admin API or private uploads).

Easiest: double-click `start-server.bat` (or run `.\start-server.ps1 [port]`, default 8002). On first run it generates an admin password and session secret, saves them in `..\cnc-private\admin.env` (outside the website folder, never served) and prints the password. To change the password, edit `ADMIN_PASSWORD` in that file and restart.

Manual alternative:

```powershell
python -m pip install -r requirements.txt
$secure = Read-Host "Choose an admin password" -AsSecureString
$env:ADMIN_PASSWORD = (New-Object System.Net.NetworkCredential("", $secure)).Password
$env:SESSION_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
python -m uvicorn server:app --host 127.0.0.1 --port 8002
```
Then open http://localhost:8002 and http://localhost:8002/admin.html. Admin sign-in is password-protected and rate-limited.

Private file metadata is stored in SQLite and file contents are stored outside the website folder. By default the data directory is a sibling folder named `cnc-private`; set `APP_DATA_DIR` to a persistent, backed-up disk path for deployments. Uploads are limited to 50 MB each (100 MB per batch). Expired files are purged hourly and whenever the admin list is opened.

## Putting it on GitHub
Secrets and private data are already excluded by `.gitignore` (the admin password lives in `../cnc-private/admin.env`, outside this folder; uploads and the quote database live there too). From this folder:

```powershell
git init
git add .
git status          # check: no admin.env, no .sqlite3, no __pycache__
git commit -m "Laser ART Lixus website"
git branch -M main
git remote add origin https://github.com/<your-account>/<repo-name>.git
git push -u origin main
```

## Hosting a test version
**Recommended: Render (free, full site incl. admin).** The repo contains `render.yaml`:
1. Sign in at render.com with GitHub → **New → Blueprint** → choose the repo.
2. Enter an `ADMIN_PASSWORD` when asked (`SESSION_SECRET` is generated automatically).
3. Open the `https://….onrender.com` address it gives you; the admin page is `/admin.html`.

Free-plan limits (fine for a test, not for production): the service sleeps after ~15 min without visitors (first visit then takes ~1 min), and the disk is temporary — **uploaded files, quotes, and price changes made in the admin page are lost on every restart or redeploy**. To keep admin price changes, copy them into `data/products.json` and push. For production use a paid plan with a persistent disk (`APP_DATA_DIR` on that disk) or a VPS.

**Alternative: GitHub Pages (free, static only).** Settings → Pages → Source "Deploy from a branch" → your branch / `(root)`. Catalogue, configurators, sketcher, CAD preview and WhatsApp sending work. The site detects `*.github.io` automatically (static mode, also forced with `?static`): no upload attempt, the quote message asks the client to attach the files in WhatsApp, the "Suivi" menu link is hidden, and the tracking and admin pages explain that they need the Python server. `.nojekyll` tells Pages to serve the files as they are.

### Production checklist
HTTPS; `ADMIN_PASSWORD` (long, unique), `SESSION_SECRET` (long random), `APP_COOKIE_SECURE=1`; a persistent, backed-up `APP_DATA_DIR` kept out of public backups; behind a reverse proxy start uvicorn with `--proxy-headers` so rate limits see real visitor IPs; replace the sample prices, reviews and figures (`data/site.json` → `stats`, `reviews`) with real ones.

## Note on files (DXF, PDF…)
Selected files stay in the visitor's browser while they fill in the quote (the DXF/STEP preview is local). They are uploaded to the private server folder only at the last step, when the visitor clicks **Send on WhatsApp**; each file then gets a unique reference. If the upload fails (for example when the site is served by a static server without `server.py`), the quote is still sent and the message asks the client to attach the files in WhatsApp. The reference and original filename are included in the WhatsApp quote message, so the workshop can find the plan in the admin panel. WhatsApp does not attach the file automatically. Stored files expire 15 days after upload; admins can download them or delete them sooner.

DXF/STEP previews and feature detection run in the browser. They are heuristics: tapped holes are only *probable* (a 5 mm hole may be a plain hole). For a bent STEP part, width × height and cut length are computed on the unfolded flat blank using a bend K-factor of 0.33 (`K_FACTOR` at the top of the analysis code in `js/cad-preview.js`; change it to match your press brake). Customers must review automatic values, and the workshop must verify all files before manufacture. Scanned drawings, photos and PDFs are stored for review but are **not** converted automatically into production-ready 3D CAD; their dimensions and manufacturing details must be entered manually. A later image-to-vector tracing tool could provide a draft, but it would still need scale calibration and human verification. CAD preview libraries load from public CDNs, so an internet connection is needed to initialize the viewer; the source CAD file is uploaded to the private server for the quote, not sent to those libraries.
