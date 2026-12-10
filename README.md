# Wisdom Wealth International School — Billing System

**Live (hosted) copy: https://wwiscslab.github.io/wwis-billing/**
Source code: https://github.com/wwiscslab/wwis-billing

A complete, offline-first web app for the bursar's office. It creates three kinds of
bills — **School Fee**, **Bus Fee** and **Uniform Fee** — lets you edit every detail on
a live bill template, prints or saves PDFs, and sends the bill to a parent on WhatsApp.

No installation, no accounts on a server, no monthly fee. All data stays on the computer
it is used on.

---

## 1. Start the app

### Option A — Windows launcher (recommended)

Double-click **`start.bat`**.

It starts a tiny local web server and opens the app at
`http://127.0.0.1:5180/`. Keep the small "WWIS Billing Server" window open while you work.
Closing that window stops the app.

### Option B — single file

Double-click **`WWIS-Billing-System.html`**. It contains the whole app in one file and
works without a server. This is the easiest file to copy to a USB stick or email to
another computer. (WhatsApp and printing still need the usual internet/printer.)

### Option C — any web server

Upload the folder to any static web host (it has a manifest and service worker, so it can
be installed like an app) or run:

```
python -m http.server 5180
```

---

## 2. Sign in

| User ID | Password |
| --- | --- |
| `admin` | `WWIS@2026` |

The first-run screen shows these credentials. **Change the password immediately** in
**Settings → Security**. Tick "Remember my user ID" to save the user ID on that computer.

After five wrong attempts, sign-in locks for 30 seconds.

---

## 3. Create a bill

1. Choose one of the three cards on the dashboard, or use the sidebar.
2. Fill in the student details. The bill number is generated automatically.
3. Edit the line items:
   * **School Fee** — tuition, development/activity, examination, or any other charge.
   * **Bus Fee** — add the bus route and pick-up/drop point; set the term charge.
   * **Uniform Fee** — each line has a **size**, quantity and unit price.
4. Adjust the discount and "amount already paid" if needed.
5. Add the parent's WhatsApp number (use the international format, e.g. `+256 772 123 456`).
6. Watch the **live preview** update on the right/below.

Buttons:

* **Save bill** — stores the bill in **Bills & records**.
* **Print / PDF** — opens the print dialog; choose "Save as PDF" to get a PDF file.
* **Send on WhatsApp** — saves the bill if needed, then opens WhatsApp with a ready-written
  message containing the bill details. Press **send** inside WhatsApp.
* **Clear template** — resets the form without touching saved bills.

Everything on the bill can be changed: student name, grade/class, amount, quantity, size,
academic term, month, date, due date, notes, payment details, and the school header.

---

## 4. WhatsApp

The app uses WhatsApp's standard click-to-chat link, so it works with a normal WhatsApp
account and needs no paid API or business verification.

* The parent's number is cleaned up automatically. If it starts with `0` (e.g.
  `0772 123 456`), the **default country code** from Settings is applied.
* The message template lives on the **WhatsApp** page. Edit it once, use placeholders such
  as `{{student}}`, `{{total}}` or `{{items}}`, and every bill follows it.
* **Send bill link** opens WhatsApp with a private, read-only web link to that exact bill.
  The parent can open the link in any browser, view the full bill, and print or save it as
  a PDF — no login needed. **Copy parent link** copies the same link to the clipboard.
* Every message that is opened is listed under **Recent sends**.
* Sending a **PDF** as an attachment is a two-step job: **Print / PDF → Save as PDF**, then
  attach that file in the WhatsApp chat. The app sends the full bill content as a message.

Bill links only work when the app is opened from a web address (for example the hosted
site or `start.bat`). If you open the HTML file directly, use the normal WhatsApp message
instead.

If your browser blocks the WhatsApp tab, the app shows a button you can click instead.

---

## 4b. Hosting it online

The app is a static website: there is no server or database bill running anywhere. That
means **each browser keeps its own data** in local storage. Hosting gives you a link you
can open anywhere, but it does not pool bills between devices. For a shared office, use
one computer as the billing computer, and send parents a **bill link** (not the app link).
Bill links work from any device and do not need a login.

Two free hosting options:

* **GitHub Pages** — create a public repository, upload this folder (or the single-file
  build as `index.html`), then Settings → Pages → Deploy from branch → `main` / root.
  The site is published at `https://<username>.github.io/<repo>/`.
* **Vercel** — sign in at vercel.com, **Add New → Project**, import the GitHub repository,
  keep the framework preset as **Other** and deploy. No build command is needed.

The repository already includes `vercel.json`, `manifest.webmanifest` and `sw.js`, so the
app can be installed from the browser menu and keeps working offline after the first load.

> On hosted sites the first-run password hint is hidden. The default login is still
> `admin` / `WWIS@2026` until you change it in Settings → Security on that device.
> The public repository does not contain any bills or parent data — only the app code.

---

## 5. Bills, records and status

**Bills & records** shows every saved bill with search and filters by type and status.
Click a row to reopen it. Each row also has buttons to edit, send on WhatsApp, or delete.

Status is calculated automatically from what has been paid:

* **Unpaid** — nothing paid
* **Part paid** — some money received
* **Paid** — balance is zero

The dashboard totals are calculated live: total billed, collected, outstanding, and bills
raised this month.

---

## 6. Settings

* School profile — name, motto, address, phone, email, website, logo, signatory.
* Billing — currency, symbol, bill prefix, next bill number, terms, classes, bank/mobile
  money details, footer note.
* Security — change the password.
* Data & backup — export/import a JSON backup, load demo bills, or erase everything.

Use **Export backup** at the end of each term. The backup contains the bills, settings and
login, so it can move the whole system to another computer with **Import backup**.

---

## 7. Good to know

* **Currency** defaults to Ugandan Shillings (UGX). Change it in Settings if needed; the
  amount-in-words line follows the chosen currency.
* **Bill numbering** looks like `WWIS-2026-0001` and increases when a new bill is saved.
  Editing a saved bill keeps its number.
* **Data is local** to the browser and computer. Clearing browser data, using private
  browsing, or erasing the app data deletes it. Keep backups.
* **Printing**: A4 is recommended. Enable "Background graphics" in the print dialog so the
  navy/gold header prints correctly.
* **The default address, phone and email are placeholders.** Replace them in Settings
  with the school's real details before sending bills.
* This build has one staff login (the bursar). It is designed for a single office computer.

---

## 8. Files

| File / folder | Purpose |
| --- | --- |
| `index.html` | The app |
| `assets/styles.css` | Design and print layout |
| `assets/data.js` | Local database, bill maths, WhatsApp message builder |
| `assets/app.js` | Screens, login, editor, records, settings |
| `assets/crest.svg` | Default school crest (replace it in Settings) |
| `manifest.webmanifest`, `sw.js` | Installable app + offline support when hosted |
| `start.bat` | Windows launcher |
| `WWIS-Billing-System.html` | Portable single-file build |
| `build_portable.py` | Rebuilds the single-file version from the source files |
| `vercel.json` | Vercel static-hosting configuration |
| `manifest.webmanifest`, `sw.js` | Installable app + offline support when hosted |

---

## 9. Troubleshooting

**The page is blank or the buttons do nothing**
Use `start.bat` rather than opening the file directly, and make sure JavaScript is enabled.

**"Could not save" / data disappears**
The browser is blocking local storage or it is full. Allow site data, remove a very large
logo, or export and erase old records.

**WhatsApp opens without the bill text**
Update the message template on the WhatsApp page, then try again. Some browsers block
pop-ups from local pages; allow pop-ups for the app and use the fallback button.

**Wrong date or currency**
Check the date fields on the bill and the currency settings in Settings.

**I forgot the password**
There is no reset e-mail because there is no server. Sign in with a backup that contains
the old login, or use **Settings → Data & backup → Erase all data** to return to the default
login (this deletes the bills too, so keep a backup).

---

Billing System v1.0 · Wisdom Wealth International School
