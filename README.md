# 🗺️ Vedvan City — Interactive Plot & Shop Availability Map

Welcome to the official digital layout map for **Vedvan City** (*Turkiyawas, Kishangarh Renwal, Jaipur*). 

This web application replaces static PDF brochures and manual phone inquiries with an interactive, live township map. Buyers, channel partners, and sales teams can explore the entire project layout on any phone or computer, check real-time plot availability, and send instant WhatsApp inquiries with a single tap.

👉 **[Open the Live Interactive Map](https://ani-gitub.github.io/vedvan-city-map/)**

---

## 🌟 Why This Project Exists

In traditional plotted developments, checking whether a specific plot is still available—or comparing dimensions and road-facing options—usually requires calling the sales office or cross-referencing printed sheets. 

**Vedvan City Interactive Map** solves this by putting the entire **89-unit** layout online in an easy-to-use visual format that works smoothly on both mobile phones and desktops without needing to install any app.

---

## ✨ What You Can Do on the Map

* **Explore the Full Township Layout:** Smoothly zoom in, zoom out, and drag across the master plan—just like Google Maps—to inspect roads, parks, landmarks (*Khatu Shyam Ji Mandir*, *NH-52*, *Major District Road-81*), and plot clusters.
* **See Real-Time Availability at a Glance:** Every residential plot and commercial shop is color-coded:
  * 🟢 **Green — Available:** Open for booking.
  * 🔴 **Red — Sold:** Already allotted.
  * 🟡 **Amber — On Hold:** Temporarily reserved or pending confirmation.
* **Filter by Status:** Tap **Available**, **Sold**, or **On Hold** at the top of the screen to immediately highlight only the units you care about and view live unit counts.
* **Jump Straight to Any Plot or Shop:** Type a unit number (such as `59`, `58-A`, or `S-11`) into the search bar to locate and center it on the map instantly.
* **View Complete Plot Specifications:** Tap any plot or shop to open its detail card showing:
  * Unit Type (*Residential Plot* or *Commercial Shop*)
  * Total Area (*in Sq. Yd.*)
  * Exact Dimensions (*in ft.*)
  * Facing & Road Width (*e.g., North & East Corner, 40ft & 30ft road*)
  * Pricing / PLC Notes & Special Remarks
* **One-Tap WhatsApp Inquiry:** Found a plot you like? Tap **Inquire on WhatsApp** to start a chat with the sales team with the exact plot number, area, and status already filled into your message.
* **Share Direct Plot Links:** Use **Copy Plot Link** to send a direct URL (for example, `?plot=25`) that opens the map directly focused on that specific plot.

---

## 🔄 How Live Updates Work (For the Sales & Admin Team)

You do **not** need coding knowledge or a developer to update plot statuses or prices:

1. **Managed via Google Sheets:** The map connects directly to a Google Sheet containing the list of plots, statuses, dimensions, and remarks.
2. **Instant Sync:** Whenever the sales team marks a plot as *Sold*, *Available*, or *On Hold* in the spreadsheet, the live website reflects the change automatically upon refresh.
3. **Built-In Reliability:** Even if the spreadsheet is temporarily offline, the map safely falls back to a built-in backup inventory file so visitors never see a broken page.

---

## 🌐 Ready for Live Web Hosting (Works Out-of-the-Box Online)

Because this application is built entirely with standard web technologies (HTML, CSS, and JavaScript) and uses clean relative file paths, **it runs reliably on any industry-standard web hosting platform** with zero backend servers, databases, or build steps required:

* **Traditional & Custom Domain Hosting:** **Hostinger**, **GoDaddy**, **Bluehost**, **Namecheap**, or any standard **cPanel / Apache / Nginx** web hosting (simply upload the files into your `public_html` folder).
* **Modern Cloud & Static Hosting:** **GitHub Pages** (currently live at [ani-gitub.github.io/vedvan-city-map](https://ani-gitub.github.io/vedvan-city-map/)), **Netlify**, **Vercel**, **Cloudflare Pages**, **AWS S3**, and **Firebase Hosting**.

Just upload the project files (keeping `index.html`, `assets/`, and `data/` together in the root directory) to any host and your live website works immediately.

---

## 🛠️ Technical Overview (For Developers)

```text
vedvan-city-map/
├── index.html          # Main page layout, filter bar, map stage, and plot details drawer
├── styles.css          # Responsive design, color-coded status themes, and mobile bottom sheet
├── app.js              # Pan/zoom engine, SVG polygon renderer, search, and live CSV loader
├── assets/
│   └── vedvan-map.png  # High-resolution master plan image (2631 × 3720 px)
└── data/
    ├── plots.csv       # Fallback plot inventory & specifications
    ├── plots.json      # Secondary JSON fallback
    └── polygons.json   # Coordinate boundaries for all 89 plots & shops
```

### Key Technical Highlights
* **Zero Build Step:** Pure HTML5, CSS3, and ES6+ JavaScript—runs directly in any modern browser.
* **Precision SVG Overlay:** Interactive `<polygon>` boundaries mapped onto a `2631 × 3720` coordinate space ensure crisp vector hit-boxes at any zoom level.
* **Visual Boundary Calibration:** Append `?calibrate=1` to the URL to launch the built-in polygon editor for adjusting plot outlines and exporting updated `polygons.json` coordinates.

---

## ⚙️ Quick Setup & Local Preview

### Connecting Your Google Sheet & WhatsApp
Edit the `CONFIG` section at the top of `app.js`:
* **Google Sheet Link:** Publish your inventory tab via **File → Share → Publish to web → CSV** and paste the link into `GOOGLE_SHEET_CSV_URL`.
* **WhatsApp Number:** Set `WHATSAPP_NUMBER` (e.g., `"9198XXXXXXXX"` with country code and no `+` or spaces).

### Running Locally on Your Computer (Optional)
If you want to preview edits locally before publishing them online, serve the root folder over HTTP:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080` in your browser.
