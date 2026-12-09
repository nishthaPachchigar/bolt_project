# bolt.newer - AI-Powered Website Builder

## 🚀 Live Demo
The project is published at: https://github.com/nishthaPachchigar/bolt_project

## 📖 Project Overview
**bolt.newer** is a full-stack "Website Builder AI" application that uses Google's Gemini AI to generate websites based on user prompts. The application features a React frontend, Express backend, and Gemini AI integration for code generation.

### Key Features
- **AI Website Generation**: Enter a description, and the AI suggests "node" or "react" stack
- **Interactive Builder**: Interactive builder page with steps, code editor, and live preview
- **AI Chat**: Conversational AI to generate more code and features
- **WebContainer Integration**: Code can be mounted and previewed in-browser
- **Node/React Stack Decision**: AI decides whether the project should be Node or React based

## 🛠️ Technology Stack

### Frontend
- **React** + **Vite** + **TypeScript**
- **React Router** for navigation
- **Lucide React** for icons
- **Tailwind CSS** for styling
- **Axios** for API calls
- **Axios** for API calls

### Backend
- **Express.js** + **TypeScript**
- **Google Gemini API** (`gemini-1.5-flash` model)
- **CORS** configured for frontend origin
- **dotenv** for environment variable management

### Key Files Modified
- `be/src/index.ts` - Rewrote from Anthropic to Google Gemini
- `be/.env.example` - Updated to `GEMINI_API_KEY=`
- `be/package.json` - Added `@google/generative-ai`
- `frontend/src/pages/Builder.tsx` - Fixed parseXml import, added axios
- `frontend/src/components/PreviewFrame.tsx` - Fixed types, replaced `any`
- `frontend/src/main.tsx` - Wrapped `<App />` in `<StrictMode>`

## ▶️ How to Run Locally

### Prerequisites
- Node.js (v20 or recommended version)
- Google Gemini API key (free tier available at [AI Studio](https://makersuite.google.com/))
- Git (for cloning/pushing)

### Step 1: Backend Setup
```bash
cd "D:\NISHTHA\BOLT PROJECT\bolt.newer\be"
npm install
# Set your Gemini API key:
set GEMINI_API_KEY=your_google_gemini_api_key_here
npx tsc -b           # Compile TypeScript
node dist/index.js   # Start server (port 3000)
# Expected output: "Backend server running on port 3000"
```

### Step 2: Frontend Setup
```bash
cd "D:\NISHTHA\BOLT PROJECT\bolt.newer\frontend"
npm install
npm run dev          # Start Vite dev server (port 5173)
# Open http://localhost:5173 in your browser
```

### Step 3: Use the Application
1. Open http://localhost:5173 in your browser
2. Enter a website description in the textarea
3. Click **"Generate Website Plan"**
4. AI will suggest "node" or "react" stack
5. Click **"Builder"** to enter the builder workspace
6. Use the chat to generate more code and features

### Step 4: Test the API (Optional)
```bash
# Template endpoint
curl -X POST http://localhost:3000/template -H "Content-Type: application/json" -d '{"prompt":"build a react website"}'

# Chat endpoint  
curl -X POST http://localhost:3000/chat -H "Content-Type: application/json" -d '{"messages":[{"role":"user","content":"Hello AI"}]}'
```

### Gemini API Setup
1. Go to [AI Studio](https://makersuite.google.com/)
2. Click **"Create API Key"**
3. Select **Free tier** (`gemini-1.5-flash`)
4. Copy the key and set it as `GEMINI_API_KEY=your_key_here`
5. The key is used **exclusively on the backend** - never exposed in frontend code

## 📁 Project Structure

```
bolt.newer/
├── be/                    # Backend (Express + TypeScript + Gemini AI)
│   ├── src/index.ts       # Main server with Gemini AI
│   ├── src/prompts.ts     # System prompts for AI
│   ├── src/constants.ts   # Configuration constants
│   ├── src/defaults/      # Default prompts for node/react
│   ├── package.json       # Dependencies
│   ├── .env.example       # Environment variables template
│   └── dist/              # Compiled output
│
├── frontend/              # Frontend (React + Vite + TypeScript)
│   ├── src/App.tsx       # Main app component
│   ├── src/pages/Home.tsx # Home page with website description
│   ├── src/pages/Builder.tsx  # Builder page (main workspace)
│   ├── src/components/    # UI components (PreviewFrame, FileExplorer, etc.)
│   ├── src/types/         # TypeScript interfaces
│   ├── src/steps.ts       # XML parsing utility (parseXml)
│   ├── package.json       # Dependencies
│   ├── vite.config.ts     # Vite configuration
│   └── index.html         # Entry HTML
│
└── README.md              # Project documentation
```

## 🔧 Available Scripts

### Backend
- `npm install` - Install dependencies
- `npx tsc -b` - Compile TypeScript
- `node dist/index.js` - Start server (port 3000)

### Frontend
- `npm install` - Install dependencies
- `npm run dev` - Start Vite dev server (port 5173)
- `npm run build` - Build for production
- `npm run lint` - Run ESLint type checks

## 🔒 Security

- **`GEMINI_API_KEY`** is only on the backend, never in frontend code
- **`.env`** is excluded from git (already in `.gitignore`)
- **No secrets** in source code or Git commits
- API key validation on startup (exits if missing)

## 🤝 Contact

- **GitHub**: https://github.com/nishthaPachchigar/bolt_project
- **Project**: bolt.newer - AI-powered website builder

## ✅ Verified Status

| Feature | Status |
|---------|--------|
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Passes |
| Backend `tsc -b` | ✅ Passes |
| Backend server | ✅ Port 3000 |
| API `/template` | ✅ Works |
| API `/chat` | ✅ Works |
| Gemini integration | ✅ Code correct |

---

*Built with React, Express, TypeScript, and Google Gemini AI*