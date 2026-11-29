# AI Diet Tracker

A modular, zero-build React web application for generating personalized daily diet plans, chatting with an AI nutrition coach, managing categorized grocery lists with PDF export, and tracking saved meal plans locally in the browser.

## Features

- **Personalized Diet Plan Generator**: Configure age, weight, height, fitness goal, activity level, dietary restrictions, and custom allergy/preference notes.
- **Daily Nutrition Breakdown**: View daily targets for calories, protein, carbs, fats, and water intake alongside meal cards (Breakfast, Lunch, Afternoon Snack, Dinner), ingredients, and daily coach tips.
- **AI Nutrition Coach**: Interactive chat synced with your active diet plan, featuring one-click quick prompts and multi-turn conversation support.
- **Smart Grocery List & PDF Export**: Automatically groups plan ingredients into *Fresh Produce & Veggies*, *Proteins & Dairy*, and *Pantry, Grains & Oils*, with checkboxes and PDF export for selected items or the full list.
- **Plan History**: Automatically saves generated plans to browser `localStorage` so you can switch between or delete previous plans.
- **Dual Mode (Gemini API + Local Fallback)**: Optionally add a Google Gemini API key (`gemini-3.5-flash-lite`) for live AI meal plans and coaching, or use the built-in local nutrition and coaching engine with no API key required.

## Tech Stack

- **UI**: React 18 (UMD via CDN, modular `.js` components using `React.createElement`)
- **Styling**: Tailwind CSS (Play CDN) + custom CSS (`Plus Jakarta Sans` font, glass cards, custom scrollbars)
- **Icons**: Lucide Icons
- **PDF Generation**: jsPDF
- **Persistence**: Browser `localStorage` (`ai_diet_plans`, `gemini_user_api_key`)

## Project Structure

```text
ai-diet-tracker/
├── index.html                              # App shell, CDN dependencies, and ordered script loader
├── README.md                               # Project documentation
└── src/
    ├── App.js                              # Root state management and tab navigation
    ├── main.js                             # ReactDOM entry point
    ├── styles/
    │   └── main.css                        # Custom font and utility styles
    ├── constants/
    │   └── dietConstants.js                # Dietary options, fitness goals, prompts, nav tabs, keys
    ├── services/
    │   ├── storageService.js               # localStorage helpers for plans and API key
    │   ├── dietPlanService.js              # Gemini API & local fallback plan generators
    │   └── coachService.js                 # Gemini API & context-aware smart coach replies
    ├── utils/
    │   ├── groceryUtils.js                 # Ingredient categorization and selection counting
    │   └── pdfExport.js                    # Formatted grocery checklist PDF generator
    └── components/
        ├── common/
        │   ├── Icon.js                     # Lucide icon wrapper
        │   ├── Header.js                   # Top navigation bar and API key modal trigger
        │   ├── StatusBanner.js             # Transient status notification bar
        │   └── ApiKeyModal.js              # Modal for storing/clearing the Gemini API key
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

## Getting Started

No Node.js installation or build step is required.

1. Clone or download this repository.
2. Open `index.html` directly in your browser (or serve the `ai-diet-tracker` folder with any static server such as VS Code Live Server).
3. *(Optional)* Click **Add Key** in the top navigation bar to enter your Google Gemini API key. Your key is stored only in your browser's `localStorage`.

> **Note:** An internet connection is required on load for the CDN libraries (React, Tailwind CSS, Lucide, jsPDF, and Google Fonts) and for optional Gemini API requests.
