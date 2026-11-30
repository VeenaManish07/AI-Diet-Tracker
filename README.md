# AI Diet Tracker

A zero-build React 18 web application paired with a Node.js Vercel Serverless Functions backend for generating personalized daily diet plans, chatting with an AI nutrition coach, managing categorized grocery lists with PDF export, and tracking saved meal plans locally in the browser.

## Features

- **Personalized Diet Plan Generator**: Configure age, weight, height, fitness goal, activity level, dietary restrictions, and custom allergy/preference notes.
- **Daily Nutrition Breakdown**: View daily targets for calories, protein, carbs, fats, and water intake alongside meal cards (Breakfast, Lunch, Afternoon Snack, Dinner), ingredients, and daily coach tips.
- **AI Nutrition Coach**: Interactive chat synced with your active diet plan, featuring one-click quick prompts and multi-turn conversation support.
- **Smart Grocery List & PDF Export**: Automatically groups plan ingredients into *Fresh Produce & Veggies*, *Proteins & Dairy*, and *Pantry, Grains & Oils*, with checkboxes and PDF export for selected items or the full list.
- **Plan History**: Automatically saves generated plans to browser `localStorage` so you can switch between or delete previous plans.
- **Server-Side Gemini AI + Local Fallback**: Calls `/api/diet/generate` and `/api/coach/chat` powered by `gemini-3.5-flash-lite` on the backend, and automatically falls back to the built-in local nutrition and coaching engine if the backend or `GEMINI_API_KEY` is unavailable.

## Tech Stack

- **Frontend**: React 18 (UMD via CDN, modular `.js` components using `React.createElement`), Tailwind CSS (Play CDN), custom CSS, Lucide Icons, jsPDF
- **Backend**: Node.js (`>=18`) Vercel Serverless Functions (`api/`) using native `fetch` and `AbortController`
- **AI Model**: Google Gemini REST API (`gemini-3.5-flash-lite`) invoked strictly from the backend
- **Persistence**: Browser `localStorage` (`ai_diet_plans`) in Phase 1 (prepared for Supabase integration in future phases)

## Project Structure

```text
ai-diet-tracker/
├── .env.example                            # Environment variable template (placeholder only)
├── .gitignore                              # Git ignore rules (.env, node_modules, .vercel)
├── index.html                              # App shell, CDN dependencies, and ordered script loader
├── package.json                            # Node.js runtime metadata and local dev script
├── README.md                               # Project documentation
├── api/
│   ├── health.js                           # GET /api/health
│   ├── diet/
│   │   └── generate.js                     # POST /api/diet/generate
│   ├── coach/
│   │   └── chat.js                         # POST /api/coach/chat
│   └── _lib/
│       ├── geminiService.js                # Server-side Gemini REST client, prompts & timeouts
│       ├── http.js                         # Method checks, safe JSON body parsing & error responses
│       └── validation.js                   # Request validation for diet profiles & coach history
├── scripts/
│   └── dev-server.js                       # Zero-dependency local HTTP server for static + /api/*
└── src/
    ├── App.js                              # Root state management, backend status & tab navigation
    ├── main.js                             # ReactDOM entry point
    ├── styles/
    │   └── main.css                        # Custom font and utility styles
    ├── constants/
    │   └── dietConstants.js                # Dietary options, fitness goals, prompts, API endpoints
    ├── services/
    │   ├── storageService.js               # localStorage helpers for saved diet plans
    │   ├── dietPlanService.js              # /api/diet/generate client & local fallback generator
    │   └── coachService.js                 # /api/coach/chat client & local smart coach replies
    ├── utils/
    │   ├── groceryUtils.js                 # Ingredient categorization and selection counting
    │   └── pdfExport.js                    # Formatted grocery checklist PDF generator
    └── components/
        ├── common/
        │   ├── Icon.js                     # Lucide icon wrapper
        │   ├── Header.js                   # Top navigation bar and backend AI status indicator
        │   ├── StatusBanner.js             # Transient status notification bar
        │   └── ApiKeyModal.js              # Backend AI Engine status & fallback info modal
        ├── generator/
        │   └── DietGeneratorForm.js        # Biometric and dietary input form
        ├── plan/
        │   └── DietPlanView.js             # Macro summary, meal cards, and coach tips
        ├── chat/
        │   └── CoachChatView.js            # AI Nutrition Coach chat interface
        ├── grocery/
        │   └── GroceryListView.js          # Categorized checklist and PDF export buttons
        └── history/
            └── PlanHistoryView.js          # Saved diet plans list and management
```

## Backend Architecture & API Endpoints

Shared backend modules live under `api/_lib/` (the leading underscore ensures Vercel does not expose helper modules as HTTP endpoints).

### `GET /api/health`
Returns backend availability and whether `GEMINI_API_KEY` is configured on the server (never exposes the key itself).

**Response (`200 OK`)**:
```json
{
  "ok": true,
  "status": "healthy",
  "service": "ai-diet-tracker-api",
  "geminiConfigured": true,
  "timestamp": "2026-11-30T00:00:00.000Z"
}
```

### `POST /api/diet/generate`
Validates biometric and dietary profile inputs, sends the structured nutrition prompt to Gemini (`gemini-3.5-flash-lite`), validates the returned JSON structure, and returns the formatted plan expected by the frontend.

**Request Body**:
```json
{
  "age": 26,
  "weight": 72,
  "height": 178,
  "goal": "Weight Loss",
  "activity": "Moderate Exercise (3-4 days/wk)",
  "dietaryRestrictions": "Vegetarian"
}
```

**Response (`200 OK`)**:
```json
{
  "id": "plan_1700000000000",
  "date": "Nov 30, 2026, 12:00 AM",
  "profile": { "...": "..." },
  "summary": { "calories": 1800, "protein": 135, "carbs": 145, "fats": 50, "waterLiters": 2.5 },
  "meals": [ ... ],
  "tips": [ ... ]
}
```

### `POST /api/coach/chat`
Validates conversation history and optional active diet plan context, sends the last 6 messages and nutrition coach system prompt to Gemini, and returns a plain-text reply.

**Request Body**:
```json
{
  "history": [
    { "sender": "ai", "text": "Hello! I am your AI Health & Nutrition Coach..." },
    { "sender": "user", "text": "Explain my current macros & calories" }
  ],
  "currentPlan": { "...": "..." }
}
```

**Response (`200 OK`)**:
```json
{
  "reply": "..."
}
```

### Error Responses
Validation errors return `400`, unsupported HTTP methods return `405`, missing server credentials return `503`, timeouts return `504`, and upstream failures return `502` in a consistent JSON shape without exposing secrets or stack traces:
```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Age must be a number between 10 and 120."
  }
}
```

## Environment Variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes (for live AI) | Server-side Google Gemini API key. Read exclusively in `api/_lib/geminiService.js`. Never exposed to the browser or returned by any endpoint. |

When `GEMINI_API_KEY` is omitted, `/api/health` reports `"geminiConfigured": false`, AI endpoints return `503 GEMINI_NOT_CONFIGURED`, and the frontend automatically falls back to its built-in local nutrition and coaching engines.

## Local Development

**Prerequisites**: Node.js 18 or higher.

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add your Google Gemini API key inside `.env`:
   ```env
   GEMINI_API_KEY=your_real_api_key_here
   ```
3. Start the local development server (serves both the static frontend and `/api/*` endpoints):
   ```bash
   npm run dev
   ```
   *(Alternatively, if you have the Vercel CLI installed, you can run `vercel dev`.)*
4. Open `http://127.0.0.1:3000` in your browser.

> **Note:** Opening `index.html` directly via `file://` still works in Local Fallback Mode, though live `/api/*` endpoints require running the local server or deploying to Vercel.

## Vercel Deployment & Security

### Deploying to Vercel
1. Import the repository into Vercel (Framework Preset: **Other**, Root Directory: `.`, no build command or output directory required).
2. Add the environment variable in the Vercel Dashboard:
   - Go to **Project Settings → Environment Variables**.
   - Add **Key**: `GEMINI_API_KEY`
   - Add **Value**: your Google Gemini API key from Google AI Studio.
   - Select the environments (**Production**, **Preview**, **Development**) and click **Save**.
3. Trigger a deployment (or redeploy if you added `GEMINI_API_KEY` after an initial deploy so serverless functions pick up the variable).

### Security & Production Readiness Notice
- **Secret Isolation**: `GEMINI_API_KEY` is read only inside server-side functions (`api/_lib/geminiService.js`) and passed via the `x-goog-api-key` request header—never in frontend JavaScript, URL query parameters, API responses, or logs.
- **No In-Memory Rate Limiting**: Serverless functions are stateless and ephemeral, so in-memory counters reset across cold starts and concurrent instances and are intentionally omitted.
- **Abuse Protection Before Unrestricted Public Use**: Because `POST /api/diet/generate` and `POST /api/coach/chat` are currently unauthenticated public endpoints, **do not expose them to unrestricted public traffic without adding abuse protection**. In upcoming phases, pair this backend with:
  1. **User Authentication**: Verify user sessions (e.g., **Supabase Auth** JWT validation in `api/_lib/`) before invoking Gemini.
  2. **Shared Rate Limiting / WAF**: Enforce per-IP or per-user quotas backed by a distributed store (e.g., **Upstash Redis** with `@upstash/ratelimit`, **Vercel KV**, or **Vercel Firewall / WAF rate limiting rules**).
