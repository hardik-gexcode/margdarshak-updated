# MARGDARSHAK v2.0 — AI Career Navigator

> Built by Hardik Gupta · JECRC Foundation, Jaipur

---

## 🚀 Quick Start (Local Development)

```bash
# 1. Install server dependencies
npm install

# 2. Optionally connect the AI and payment providers
npm run connect:live

# 3. Build the React frontend
cd app && npm install && npm run build && cd ..

# 4. Start everything on ONE port
npm start
# → http://localhost:3001
```

That's it. Landing page + React app + API all on **one port (3001)**.

---

## [GitHub and Vercel deployment guide](DEPLOYMENT.md)

## Course portal

Open **Explore Courses** from the home screen or learner dashboard. Anyone can browse the catalog, weekly syllabus, complete video list, and measured runtimes. Learners sign in when they choose to enroll and return to the selected course.

| Margdarshak course | Syllabus weeks | Lectures | Video time |
| --- | ---: | ---: | ---: |
| [Problem Solving through Programming in C](https://nptel.ac.in/courses/106105171) | 12 | 61 | 30h 51m |
| [Data Base Management System](https://nptel.ac.in/courses/106105175) | 8 | 40 | 21h 31m |
| [Programming In Java](https://nptel.ac.in/courses/106105191) | 12 | 60 | 32h 27m |
| [Programming, Data Structures And Algorithms Using Python](https://nptel.ac.in/courses/106106145) | 8 | 45 | 13h 26m |
| [Python for Data Science](https://nptel.ac.in/courses/106106212) | 4 | 40 | 15h 58m |
| [Financial Institutions and Markets](https://nptel.ac.in/courses/110105121) | 12 | 60 | 31h 19m |
| [Corporate Finance](https://nptel.ac.in/courses/110105156) | 8 | 40 | 22h 31m |
| [Investment Management](https://nptel.ac.in/courses/110105166) | 8 | 40 | 20h 18m |
| [Probability and Stochastics for finance](https://nptel.ac.in/courses/111104089) | 4 | 20 | 11h 26m |

The optional six-week Margdarshak schedule covers every lecture in order and balances weeks by video runtime. Learners can also follow the original syllabus.

The in-app HTML video player streams publisher-hosted MP4 recordings. The library contains 406 playable lectures. The C binary-search continuation and Python decision-trees topics use individually credited companion recordings. Two past finance discussions are listed in the archive and carry no required watch time or checkpoint. Recording credits and source links are available on each course page. The player skips opening cards and standalone production credits using per-recording `clipStart` and `trimEnd` values in seconds. For spoken introductions and closings, optional `headerCrops` intervals use the source clock to crop the title strip while retaining narration. The original duration field already excludes duplicated footage on recordings marked `clipEnd`. Course totals use the remaining time. Stored progress stays on the original media timeline.

Each lecture ends with two original Margdarshak questions. Learners can retry checkpoints. Their best complete attempt per lecture counts toward the overall score.

The server issues one **Margdarshak Certificate of Achievement** when learners reach the end of every lecture, submit all checkpoints and score at least 80% overall. Reaching the endpoint, even by seeking, credits that lecture’s full duration once. Recorded playback is measured separately. The public verification page shows the recipient, a stable public learner ID, course, completion date, score and certificate ID.

Use persistent storage for issued records. Every certificate QR points to `https://marg-darshak.com/verify/:id` regardless of the deployment hostname. Anyone with the code can check the issued record without signing in. The certificate can be printed or saved as PDF. Issuance and verification run on the Margdarshak server.

Run the course and payment integration tests from the repository root with `node --test courses/routes.test.js courses/payments.test.js`.

### Course access and checkout

A single course costs ₹99 and the one-time all-course pass costs ₹599. The public catalog lists the syllabus and duration. Captured payments grant access only to the purchased product. Pre-existing enrollments keep their original access. Certificates require course completion.

Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in the hosting environment. Enable automatic capture in the merchant dashboard. Register the public HTTPS endpoint `/api/payments/webhook` for `qr_code.credited`, `payment.captured`, `order.paid` and `refund.processed` with the same webhook secret. Use a persistent database. Test keys and live keys require separate database files and webhook subscriptions. Verify a test checkout in your merchant account before switching to live keys. [Razorpay integration guide](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)

AGNIBYTES30 gives 30% off either selection, resulting in ₹69.30 or ₹419.30. Set COURSE_COUPONS_JSON to {"AGNIBYTES30":null} to disable it. Additional uppercase codes can specify a whole percent or fixed paiseOff. A private rule with percent set to 100 lets signed-in learners redeem the selected plan for ₹0 without a gateway order. Store private codes on the server and redeploy after changing settings.

When staff accounts are configured, a learner can submit a payment made to a class coordinator. In /admin, open Review payments. All staff see the queue, which refreshes every 20 seconds while visible. Verify the learner, product, amount and coordinator independently. One approval grants access. A decline requires a reason and allows resubmission. Decisions appear in History.

With QR Codes enabled in Razorpay, checkout can also request a fixed-amount, single-use UPI QR that expires in 15 minutes. The server checks signed events and reconciles missing callbacks against the Razorpay API. Set RAZORPAY_QR_ENABLED=false if your account only supports standard checkout.

### Admin sign-in

Staff sign in at `/admin` with a separate ID and password. The homepage also routes login IDs ending in `.admin` to staff sign-in. The app build emits a standalone admin page with its scripts and styles included. It uses the staff session cookie independently of learner browser storage. Public learner registration only creates learner accounts. The default `ADMIN_ACCOUNTS_JSON={}` enables no admin IDs. To provision staff, generate a password hash with `node scripts/admin-password.js` from a terminal, then set the hosting secret to a JSON object mapping each lowercase admin ID to its generated hash. Removing an ID or changing its hash invalidates its current sessions after restarting. Use HTTPS for the production site and set `NODE_ENV=production` for secure admin cookies.


The admin directory supports name, email, city and ID searches. Individual records include progress, orders, discounts, certificates and account events. Activity history begins when tracking is enabled. It stores event labels, timestamps, course context and scores. Chat messages, submitted answers and passwords are excluded. Limit staff access and tell learners about activity tracking.

For account recovery, verify the learner’s identity, open their record and select **Password recovery**. Confirm your own admin password and share the resulting link privately. Only the newest link works, for 15 minutes and one use. Completing the reset ends the learner’s existing sessions. No password or reset token belongs in source control.

## Connecting live services

To connect just Gemini on Windows, open **Connect Gemini.cmd**. The masked dialog checks the key using a small request to Google before saving it in the ignored local `.env` file. It leaves payment settings alone and never purchases credits. A preview bound to 127.0.0.1 reloads this key automatically. Restart other servers after changing settings.

Obtain the API key for your project in [Google AI Studio](https://aistudio.google.com/apikey) and the keys for the correct mode of your [Razorpay account](https://dashboard.razorpay.com/). Enter credentials only on the server. Keep production learner records and credentials out of the repository. Set `DB_PATH` to a private, persistent SQLite file outside the checkout, separate from the repository’s existing development database.

For local setup run `npm run connect:live` in a terminal. It accepts hidden input, preserves other settings in the ignored `.env`, and checks both services. In a hosted deployment use the host’s secret manager and restart the service. `npm run check:live` sends a small Gemini request, authenticates against the Razorpay Orders API without creating an order or a charge, and checks webhook settings. Configure and verify webhook delivery in the merchant dashboard.

On Windows you can also open **Connect live services.cmd** from the project root. Test checkout can use a Razorpay test key pair without a webhook secret. The live all-course pass needs the live key pair and webhook secret. An interrupted checkout is checked against Razorpay when the signed-in learner returns. Checkout never grants access for an unconfirmed payment.

### Margdarshak AI and cost controls

The bottom-right assistant and the full chat page share one session. The server answers platform questions from the catalog, the signed-in learner’s course progress, saved results and pass status. It does not send the chat transcript to a model. The first conversation earns 5 XP. A request to recommend a course for a saved goal can ask Gemini to select a single catalog entry. It uses at most 128 output tokens. Explicit questions such as “Explain recursion” can request a 256-token explanation of a known syllabus topic. Only the catalog topic and course title go to the model. Other chat messages do not call the model. Without a key, local course matching remains available and the scan and roadmap forms show a syllabus-based guide.

Gemini skill scans and plans use bounded profile fields and at most 3,072 output tokens per call. The default model is `gemini-3.1-flash-lite`. Change it with `GEMINI_MODEL`. The authenticated tools share a daily budget of `AI_DAILY_PER_LEARNER=3` and `AI_DAILY_TOTAL=100` across all learners. Both reset at midnight IST. Set either cap to zero to disable model calls in the app. The setup check runs separately. A failed request still uses a slot. Identical successful requests reuse the same learner’s result for the day without extra model calls or XP. SQLite holds the usage counters and cached results. Previous days are cleared when new requests arrive.

Live openings checks public employer job boards and caches successful samples for ten minutes. The other market tabs use illustrative reference data.

Run `npm test` for simulated checkout, enrollment, certificate, assistant and credit limit tests.

---

## 🗃️ Database — How Data Is Stored

### Local SQLite and hosted libSQL
- **Free, file-based, zero cloud needed**
- All data saved to `margdarshak.db` in the project root
- Data **persists across server restarts** — no data loss
- When you deploy to Render/Railway/VPS, the db file stays on the server disk

### What's stored:
| Table | What |
|-------|------|
| `users` | name, email, hashed password, background, goal, city, XP, badges, avatar path, AI analysis |
| `sessions` | login tokens (UUID) |

### How to view your data:
```bash
# Install SQLite CLI (free)
sudo apt install sqlite3        # Ubuntu/Render
brew install sqlite3            # Mac

# Open and query
sqlite3 margdarshak.db
sqlite> SELECT name, email, xp, level FROM users;
sqlite> SELECT COUNT(*) FROM users;
sqlite> .quit
```

Or use **DB Browser for SQLite** (free GUI): https://sqlitebrowser.org

### Backup (for .in deployment):
```bash
# Simple backup — just copy the file
cp margdarshak.db margdarshak_backup_$(date +%Y%m%d).db
```

---

## 🔐 Password Security

Passwords are **NEVER stored as plain text**.

The system uses **scrypt** (Node.js built-in `crypto.scryptSync`):
1. A random 16-byte salt is generated for each password
2. scrypt derives a 64-byte hash from `password + salt`
3. Only `salt:hash` is stored in the database
4. On login, the same operation is run and compared — the original password is never recoverable

**Even if someone gets your database file, passwords cannot be reversed.**

---

## 🌐 Deploying to a .in Domain (Render + Namecheap/GoDaddy)

### Option A: Render.com (Free Tier — Recommended)

1. **Push to GitHub:**
   ```bash
   git init && git add . && git commit -m "MARGDARSHAK v2"
   git remote add origin https://github.com/hardik-gexcode/margdarshak
   git push -u origin main
   ```

2. **On Render.com:**
   - New → Web Service → Connect GitHub repo
   - Build Command: `npm install && cd app && npm install && npm run build && cd ..`
   - Start Command: `node server.js`
   - Add environment variable: `GEMINI_API_KEY=your_key`
   - Deploy!

3. **Persistent disk (for SQLite):**
   - In Render dashboard → your service → Disks → Add Disk
   - Mount path: `/opt/render/project/src`
   - This keeps `margdarshak.db` alive between deploys

4. **Connect .in domain:**
   - Render → Settings → Custom Domains → Add `margdarshak.in`
   - In your domain registrar DNS: Add CNAME → your-app.onrender.com

### Option B: Railway.app

```bash
railway login
railway new
railway add
railway up
# Set GEMINI_API_KEY in Railway dashboard env vars
```

### Option C: VPS (DigitalOcean/Hostinger)

```bash
# On your server:
git clone your-repo
cd margdarshak
npm install && cd app && npm install && npm run build && cd ..
cp .env.example .env && nano .env  # add Gemini key

# Run with PM2 (keeps running after logout)
npm install -g pm2
pm2 start server.js --name margdarshak
pm2 startup && pm2 save

# Nginx reverse proxy (optional, for port 80/443):
# server { listen 80; location / { proxy_pass http://localhost:3001; } }
```

---

## ✅ Bugs Fixed in v2.0

| Bug | Fix |
|-----|-----|
| Photo upload not working | Fixed base64 stripping, canvas resize/compress, correct URL path `/uploads/...` |
| Unauthorized on AI Skill Scan & Chat | `api()` now always reads token from `localStorage` not React state (state is empty on page refresh) |
| Passwords in plain text | scrypt hashing with random salt |
| Data lost on restart | SQLite replaces in-memory Map |
| Frontend and backend on different ports | Already unified — server serves React build. Just `npm run build` then `npm start` |
| No founder name in app | Removed from all UI |

---

## 📁 Clean Project Structure

```
margdarshak/
├── server.js          # Express API + serves React build
├── package.json       # Server deps
├── .env               # GEMINI_API_KEY (create from .env.example)
├── .env.example       # Template
├── index.html         # Cinematic landing page (3D scroll animations)
├── margdarshak.db     # SQLite database (auto-created on first run)
├── uploads/           # Avatar images (auto-created)
└── app/               # React frontend
    ├── package.json
    ├── public/
    └── src/
        ├── App.js
        ├── index.js
        ├── index.css
        ├── context/AuthContext.js   # Fixed token handling
        ├── components/AppShell.js
        └── pages/
            ├── Auth.js
            ├── Dashboard.js
            ├── Analyze.js      # AI Skill Scan
            ├── Roadmap.js      # 90-day plan
            ├── Market.js       # Market intel
            ├── Chat.js         # AI Mentor
            ├── Badges.js       # XP & Leaderboard
            └── Profile.js      # Fixed avatar upload
```

---

## 🧑‍💻 Development Mode (two terminals)

```bash
# Terminal 1 — Server
npm run dev    # nodemon — auto-restarts on changes

# Terminal 2 — React dev server (hot reload)
cd app && npm start
# React runs on :3000, proxies API calls to :3001
```

---

## 📊 Viewing User Data (Admin)

```bash
sqlite3 margdarshak.db "SELECT name, email, xp, level, json_array_length(badges) as badge_count FROM users ORDER BY xp DESC;"
```

---

Built with ❤️ for India's next generation of professionals.
