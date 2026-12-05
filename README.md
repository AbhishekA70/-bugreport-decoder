<p align="center">
  <img src="./assets/banner.svg" alt="BugReport Decoder Animated Banner" width="100%" />
</p>

<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=18&duration=2600&pause=900&color=38BDF8&center=true&vCenter=true&width=720&lines=Decode+Android+%26+iOS+Bug+Reports+Locally+in+Seconds;Web+Worker+Streaming+%2B+In-Browser+SQLite+(WASM);Battery+Health+%E2%80%A2+Kernel+Panics+%E2%80%A2+Thermal+%26+UFS+Wear;Zero+Data+Leaves+Your+Device" alt="Typing Animation" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss" alt="Tailwind CSS" />
</p>

---

## 🚀 Quick Start

```bash
git clone [https://github.com/AbhishekA70/-bugreport-decoder.git](https://github.com/AbhishekA70/-bugreport-decoder.git)
cd ./-bugreport-decoder
pnpm install
pnpm dev
# 📱 BugReport Decoder — Mobile Forensic Diagnostic Suite

> A privacy-first, local-first forensic analysis tool for iOS and Android diagnostic files.  
> Decode bugreports, IPS/panic logs, Powerlog SQLite, kernel panics, battery health, storage errors, and more — all client-side with an optional Node.js API fallback.

![Next.js](https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss)
![pnpm](https://img.shields.io/badge/pnpm-12-F69220?style=for-the-badge&logo=pnpm)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript)

---

## 🚀 Features

- **Multi-format support**: Android bugreports (`.zip`, `.txt`, `.gz`), iOS diagnostics (`.ips`, `.ips.ca.synced`, `Powerlog_*.tar.gz`, `.PLSQL`, `.rar`)
- **Local-first browser engine**: Web Worker parses files entirely in the browser — no data leaves your device for large uploads
- **Node.js API endpoint**: Server-side analysis for files up to 4 MiB via `/api/analyze`
- **OEM-specific decoding**: Apple, Samsung, Xiaomi/Redmi/POCO, OPPO/OnePlus/Realme, Vivo/iQOO, Motorola, Pixel/AOSP
- **Battery health & cycle count extraction** across all major OEMs
- **Kernel panic, storage I/O, PMIC, thermal, LMK, ANR, modem SSR detection**
- **Forensic findings dashboard** with severity classification (Critical / Warning / Info / Healthy)
- **100% file verification audit ledger** + raw artifact explorer
- **Export to Markdown** and **Print to PDF**
- **Responsive dark-themed UI** with mobile support

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js 16 (App Router) |
| UI Library | React 19 |
| Styling | Tailwind CSS v4 + shadcn/ui |
| Language | TypeScript 5.7 |
| Package Manager | pnpm 12 |
| SQLite (WASM) | sql.js |
| ZIP handling | jszip, busboy |
| Analytics | @vercel/analytics |
| Icons | lucide-react |

---

## 📋 Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** v18 or newer ([download](https://nodejs.org/))
- **pnpm** v8 or newer (`npm install -g pnpm`)

---

## 📦 Installation

### 1. Clone the repository

```bash
git clone https://github.com/AbhishekA70/bugreport-decoder.git
cd bugreport-decoder
```

### 2. Install dependencies

```bash
pnpm install
```

---

## ▶️ How to Run

### Development mode (with hot reload)

```bash
pnpm dev
```

Then open your browser at: **http://localhost:3000**

### Production build

```bash
pnpm build
```

### Start production server

```bash
pnpm start
```

---

## 📁 Project Structure

```
bugreport-decoder/
├── app/
│   ├── layout.tsx              # Root layout with metadata & analytics
│   ├── page.tsx                # Main page (embeds decoder.html)
│   ├── globals.css             # Tailwind v4 + design tokens
│   └── api/
│       └── analyze/
│           └── route.ts        # Server-side diagnostic analysis API (Node.js)
├── components/
│   └── ui/
│       └── button.tsx          # shadcn/ui Button component
├── lib/
│   └── utils.ts                # cn() utility for Tailwind class merging
├── public/
│   ├── decoder.html            # Standalone forensic UI (embedded in page.tsx)
│   ├── icon.svg
│   ├── icon-light-32x32.png
│   ├── icon-dark-32x32.png
│   ├── apple-icon.png
│   └── placeholder-*
├── .gitignore
├── next.config.mjs             # Next.js configuration
├── tailwind.config / postcss.config.mjs
├── tsconfig.json
├── components.json             # shadcn/ui configuration
├── pnpm-workspace.yaml
├── package.json
└── README.md
```

---

## 🔌 API Reference

### POST `/api/analyze`

Analyzes uploaded diagnostic files server-side.


**Request:** `multipart/form-data` with one or more files  
**Max size:** 4 MiB per request  
**Max files:** 30 per request  
**CORS:** Same-origin only

**Response:**
```json
{
  "report": {
    "oem": "Apple",
    "isApple": true,
    "archiveType": "Apple IPS / CoreAnalytics",
    "deviceTitle": "iPhone 15 Pro",
    "deviceSub": "iOS 17.4 • Build 21E237 • SKU ...",
    "criticalCount": 0,
    "warningCount": 1,
    "totalFiles": 12,
    "totalLines": 5432,
    "battery": {
      "healthPct": 85,
      "sourceField": "MaximumCapacityPercent",
      "capDisplay": "3150 / 3200 mAh",
      "cyclesDisplay": "450 cycles",
      "level": 87,
      "voltageMv": 4150,
      "tempC": "32.5"
    },
    "findings": [...],
    "ledger": [...],
    "previews": {...}
  },
  "processing": "nodejs",
  "filesReceived": 3
}
```

---

## 📂 Supported File Formats

| Platform | Extensions | What's Decoded |
|----------|-----------|----------------|
| **Apple iOS/iPadOS** | `.ips`, `.ips.ca.synced`, `.panic`, `Powerlog_*.tar.gz`, `.PLSQL`, `.zip`, `.rar` | Kernel panics (bug_type 210), crashes (309/308/109), Jetsam (298), CoreAnalytics (211), battery health, cycle count, baseband, WiFi chip, capacity, RAM |
| **Samsung Galaxy** | `.zip`, `.txt`, `.gz` | One UI version, `mSavedBatteryAsoc`, `mSavedBatteryUsage` cycles, tombstones, NFC HAL errors |
| **Xiaomi/Redmi/POCO** | `.zip`, `.txt`, `.gz` | HyperOS/MIUI version, `MF_05/MF_06/MF_02` battery, `mi_thermald`, `millet_pkg`, `clean_up_mem` |
| **OPPO/OnePlus/Realme** | `.txt`, `.zip` | `batt_soh`/`ui_soh`, Theia hang monitor, OplusHans freezer telemetry |
| **Vivo/iQOO** | `.txt`, `.zip` | `ro.vivo.market.name`, OriginOS/Funtouch build props, `vivo_thermal` throttling |
| **Motorola/Pixel/AOSP** | `.zip`, `.txt`, `.gz` | dumpstate, Android 14+ battery health, DISKSTATS, UFS wear, pstore/console-ramoops, LMK, ANR, modem SSR |

---

## 🌐 Deployment

### Vercel (Recommended)

1. Push your code to GitHub
2. Import the repository in [Vercel](https://vercel.com)
3. Configure build settings:
   - **Build Command:** `pnpm build`
   - **Output Directory:** `.next`
   - **Install Command:** `pnpm install`
4. Click Deploy

### Docker (Optional)

```dockerfile
FROM node:20-alpine
RUN corepack enable && corepack prepare pnpm@12 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install
COPY . .
RUN pnpm build
EXPOSE 3000
CMD ["pnpm", "start"]
```

Build and run:

```bash
docker build -t bugreport-decoder .
docker run -p 3000:3000 bugreport-decoder
```

---

## 🔒 Privacy & Security

- **Client-side processing**: Large files are analyzed entirely in the browser using a Web Worker — no data is uploaded to any server
- **Server-side fallback**: Only files ≤ 4 MiB are sent to the `/api/analyze` endpoint, and only same-origin requests are accepted
- **No telemetry on uploads**: `@vercel/analytics` only tracks page views in production, not file contents
- **Local-only**: No user diagnostic data is stored or logged

---

## 🛠 GitHub Setup

Follow these steps to push this project to GitHub:

### 1. Initialize Git (if not already done)

```bash
git init
git add .
git commit -m "Initial commit: BugReport Decoder — Mobile Forensic Diagnostic Suite"
```

### 2. Create a repository on GitHub

1. Go to [github.com](https://github.com) and sign in
2. Click **"New repository"** (or the `+` icon → New repository)
3. Name it (e.g., `bugreport-decoder`)
4. Choose **Public** or **Private**
5. **Do NOT** initialize with README, .gitignore, or license (we already have them)
6. Click **Create repository**

### 3. Connect local repo to GitHub

```bash
git remote add origin https://github.com/AbhishekA70/bugreport-decoder.git
git branch -M main
git push -u origin main
```

### 4. Verify

Refresh your GitHub repository page — all files should now be visible.

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add: your feature description"`
4. Push to the branch: `git push origin feature/your-feature`
5. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

---

## ⚠️ Disclaimer

This tool is for **educational and diagnostic purposes only**. It parses locally generated diagnostic files and does not guarantee hardware fault detection. Always back up important data before performing device repairs or diagnostics.

---

<div align="center">
  <p>Built with ❤️ for mobile forensic diagnostics</p>
  <p><a href="#">BugReport Decoder</a> • Mobile Forensic Diagnostic Suite</p>
</div>
