# Fabula

An AI-powered study and discussion partner that turns your PDFs, documents, and notes into interactive learning sessions with voice conversation, emotion-aware responses, and quiz tracking.

![Python](https://img.shields.io/badge/Python-3.10+-blue)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-green)
![License](https://img.shields.io/badge/License-MIT-yellow)

## What It Does

Upload your study materials and Fabula creates a focused discussion around them. It talks to you, quizzes you, explains concepts like a podcast, and adapts its tone based on whether you sound confused, confident, or frustrated.

All LLM processing runs locally via Ollama. Your study content never leaves your machine.

## Features

### 6 Study Modes

| Mode | Description | Voice |
|------|-------------|-------|
| **Quiz Me** | Generates questions from your resources and tracks accuracy | You talk |
| **Active Recall** | Presents concepts for you to recall from memory | You talk |
| **Explain** | Explains chapters in a conversational podcast style | Listen only |
| **I Have a Doubt** | Answer your questions using only the uploaded material | You talk |
| **Glossary** | Extracts and defines key terms and concepts | Listen only |
| **Recap Errors** | Reviews past quiz mistakes (unlocks after first quiz) | You talk |

### Core Capabilities

- **Voice Interaction** - Record and speak naturally; Fabula responds with synthesized speech
- **Emotion Detection** - Detects confusion, confidence, frustration, etc. from your voice and adapts explanations accordingly
- **Resource-Grounded** - LLM answers strictly from your uploaded materials (PDFs, DOCX, TXT, audio)
- **Speech Pauses** - LLM inserts natural pause markers (`...`) that become real silence gaps in the audio
- **Quiz Tracking** - Accuracy stats, error logs, and a 7-day study time chart
- **Session Logs** - Transcripts of past sessions stored per discussion
- **Dark Mode** - Toggle between light and dark themes
- **Resizable Panes** - Drag handles to adjust the resources, visualizer, and transcript panel widths

### Shape Visualizer

The center of the discussion view features 18 animated shapes (9 main + 9 smaller gap shapes) arranged in an orbital ring:

- **Idle** - Shapes stay still
- **Listening** - Shapes wobble with your voice amplitude
- **Thinking** - Gentle breathing pulse
- **Speaking** - Ring rotates, shapes bounce and spin

Colors shift between pastel (inactive) and saturated (active mode).

## Tech Stack

| Component | Technology |
|-----------|------------|
| Backend | FastAPI (Python) |
| LLM | Ollama with Llama 3.2 (local) |
| Speech-to-Text | Smallest.ai Waves API |
| Text-to-Speech | Smallest.ai Lightning API |
| Emotion Detection | Smallest.ai (via STT response) |
| Frontend | Vanilla JavaScript, HTML5 Canvas |
| Storage | JSON files (server-side) |

## Prerequisites

- **Python 3.10+**
- **Ollama** installed and running with the `llama3.2` model
- **Smallest.ai API key** (sign up at [smallest.ai](https://smallest.ai))

## Setup

### 1. Install Ollama and pull the model

```bash
# Install Ollama from https://ollama.ai
ollama pull llama3.2
```

### 2. Clone and install dependencies

```bash
git clone https://github.com/Aacashi/fabula.git
cd fabula
pip install -r requirements.txt
```

### 3. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and add your Smallest.ai API key:

```
SMALLEST_API_KEY=your_api_key_here
OLLAMA_HOST=http://localhost:11434
```

### 4. Run

```bash
python main.py
```

Open **http://localhost:8000** in your browser.

### 5. First-time setup in the app

1. Click the **gear icon** (bottom-right) and enter your Smallest.ai API key
2. Click **+** to create a new discussion
3. Give it a name and upload at least one source file (PDF, DOCX, or TXT)
4. Select a mode from the bottom bar and start studying

## Project Structure

```
fabula/
├── main.py                  # FastAPI backend, API endpoints, LLM/TTS/STT integration
├── requirements.txt         # Python dependencies
├── .env.example             # Environment variable template
├── data/                    # Runtime storage (discussions, extracted text, uploads)
└── static/
    ├── index.html           # Main HTML (home page, discussion page, modals, panels)
    ├── style.css            # Styling with CSS variables, dark mode, responsive layout
    ├── app.js               # Frontend logic (recording, mode switching, API calls)
    ├── blob.js              # Shape ring visualizer (Canvas 2D animation)
    └── audio-processor.js   # AudioWorklet for real-time mic level monitoring
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | Serve the app |
| `GET` | `/api/discussions` | List all discussions |
| `POST` | `/api/discussions` | Create a new discussion |
| `GET` | `/api/discussions/{id}` | Get discussion details |
| `DELETE` | `/api/discussions/{id}` | Delete a discussion |
| `POST` | `/api/discussions/{id}/resources` | Upload a resource file |
| `DELETE` | `/api/discussions/{id}/resources/{rid}` | Remove a resource |
| `POST` | `/api/stt` | Speech-to-text (Smallest.ai) |
| `POST` | `/api/tts` | Text-to-speech with pause support (Smallest.ai) |
| `POST` | `/api/chat` | Chat with LLM using resource context (Ollama) |
| `POST` | `/api/voice-chat` | Full voice flow: STT -> LLM -> TTS |
| `POST` | `/api/discussions/{id}/quiz-result` | Record a quiz answer |
| `POST` | `/api/discussions/{id}/study-time` | Log study time |
| `POST` | `/api/discussions/{id}/session-log` | Save session transcript |

## How It Works

```
                     ┌──────────────┐
                     │  Your Voice  │
                     └──────┬───────┘
                            │ WAV (16kHz mono)
                            v
                   ┌────────────────┐
                   │  Smallest.ai   │
                   │  STT + Emotion │
                   └────────┬───────┘
                            │ transcript + emotions
                            v
               ┌────────────────────────┐
               │  Ollama (Llama 3.2)    │
               │  + Resource Context    │
               │  + Emotion Adaptation  │
               └────────────┬───────────┘
                            │ response with ... pause markers
                            v
                   ┌────────────────┐
                   │  Smallest.ai   │
                   │  TTS + Silence │
                   └────────┬───────┘
                            │ WAV audio
                            v
                     ┌──────────────┐
                     │   Playback   │
                     └──────────────┘
```

## License

MIT
