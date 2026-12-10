# Lost & Found Detective — AI-Powered Campus Recovery Platform

Lost & Found Detective helps students recover misplaced campus belongings by combining **transparent rule-based matching**, **Gemini multimodal image + text comparison**, and **private ownership verification questions**.

---

## 1. Project Folder Structure (File-by-File Guide)

- `server.ts` — The backend Express server. It handles API requests (`/api/items`, `/api/matches`, `/api/ai/analyze-photo`, `/api/items/:id/verify`, `/api/notifications`), saves uploaded photos to `uploads/`, and serves the React frontend.
- `server/db.ts` — Sets up the SQLite database (`data/lost_and_found.db`), hashes private verification answers with SHA-256, strips private contact details from public API responses, and seeds realistic sample campus items on first run.
- `server/matcher.ts` — The **basic deterministic matching algorithm** (`computeRuleMatch`). It calculates a transparent `0–100` Rule Score using:
  - Category match (`30 pts`)
  - Campus location match (`25 pts`)
  - Date proximity (`15 pts`)
  - Keyword overlap in title and description (`30 pts`)
- `server/gemini.ts` — The **real AI matching module** using Google's `@google/genai` SDK (`gemini-4-hydrogen`) on the server:
  - `analyzeItemPhotoWithGemini`: Inspects a newly uploaded item photo and suggests a title, category, description, and verification question.
  - `compareItemsWithGemini`: Sends both the Lost and Found photos + metadata to Gemini to produce an AI similarity score, reasoning, similarities, differences, and a suggested handoff check.
- `src/App.tsx` — Main responsive dashboard with Overview stats, Browse & Filter directory (Grid + Table views), AI Matches tab, and Notifications feed.
- `src/components/ReportModal.tsx` — Lost & Found submission form with client-side photo resizing, Gemini Photo Auto-Fill, validation, and private question setup.
- `src/components/VerifyModal.tsx` — Item inspection modal and private ownership check that unlocks reporter contact details only when the security question is answered correctly.
- `src/components/MatchesView.tsx` — Side-by-side Lost vs. Found match cards that clearly separate Rule-Based scores from Gemini AI multimodal scores.
- `Dockerfile` — Container recipe to deploy the app to Google Cloud Run.

---

## 2. How Privacy & Matching Work

1. **Private Information Protection**: Public endpoints (`GET /api/items` and `GET /api/matches`) strip `reporter_name`, `reporter_contact`, and `verification_answer_hash`. Contact info is only returned in the response of `POST /api/items/:id/verify` after the claimant answers the private verification question correctly.
2. **Real AI vs. Basic Matching**: Every candidate pair starts with the deterministic `Rule Score` (`server/matcher.ts`). Clicking **Run Gemini AI Visual Match** calls the real Gemini API (`server/gemini.ts`) on the server—no fake or simulated AI scores are used.

---

## 3. Running Locally (Step-by-Step)

1. **Install Node.js (v22+)**: Check with:
   ```bash
   node -v
   npm -v
   ```
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Set your environment variables**:
   Create a `.env` file (based on `.env.example`) and add your Gemini API key:
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   PORT=3000
   ```
4. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

---

## 4. Deploying to Google Cloud Run

Make sure you have the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) installed and logged in (`gcloud auth login`).

1. **Set your Google Cloud project**:
   ```bash
   gcloud config set project YOUR_PROJECT_ID
   ```
2. **Enable Cloud Run & Cloud Build APIs**:
   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com
   ```
3. **Build and deploy from source using the included `Dockerfile`**:
   ```bash
   gcloud run deploy lost-and-found-detective \
     --source . \
     --region asia-east1 \
     --allow-unauthenticated \
     --set-env-vars GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   ```
   *(Note: For production durability across container restarts on Cloud Run, attach a Cloud Storage bucket or persistent volume for `data/` and `uploads/`, or swap `server/db.ts` to Cloud SQL / Firestore.)*

---

## 5. Hackathon Demo Cheat Sheet (Sample Verification Answers)

You can test the private ownership verification right away on the pre-seeded campus items:
- **Casio Calculator (`LF-1005`)**: Answer `M. Chen / ENG` (visible on the back cover sticker in the photo!)
- **Navy Blue Water Bottle (`LF-1002`)**: Answer `Hydro Flask`
- **White Earbuds Case (`LF-1004`)**: Answer `blue lanyard`
