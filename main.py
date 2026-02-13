import os
import json
import uuid
import struct
import time
import traceback
from pathlib import Path
from datetime import datetime, date

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import httpx

load_dotenv()

app = FastAPI(title="Fabula - Study & Discussion Partner")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATA_DIR = Path(__file__).parent / "data"
DATA_DIR.mkdir(exist_ok=True)

OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://localhost:11434")

SMALLEST_STT_URL = "https://waves-api.smallest.ai/api/v1/pulse/get_text"
SMALLEST_TTS_URL = "https://waves-api.smallest.ai/api/v1/lightning/get_speech"

FORMAT_RULE = (
    " STRICT FORMATTING RULE: only use lowercase letters and numbers in your response. "
    "no uppercase letters. no markdown symbols like *, #, -, >, `, or _. "
    "punctuation marks like periods, commas, question marks, exclamation marks, colons, and semicolons are allowed. "
    "use plain text only. no bullet points, no bold, no italics, no headers, no lists with dashes or asterisks. "
    "PAUSE RULE: insert ... (three dots) wherever there should be a natural pause in speech. "
    "use ... for dramatic effect, to let a point sink in, between topic transitions, "
    "before important words, or after asking a question. "
    "example: so the key idea here is ... that energy cannot be created or destroyed ... "
    "it can only change form. ... now, let me ask you something."
)

MODE_PROMPTS = {
    "quiz_me": (
        "you are a study quiz master. based only on the provided resource content, "
        "generate a clear question to test the student's understanding. "
        "ask one question at a time. if the student answers, evaluate their answer "
        "against the resource content and tell them if they're correct or not, "
        "explaining why. then ask the next question. "
        "vary question types: multiple choice, short answer, true/false, fill in the blank. "
        "track which topics they struggle with." + FORMAT_RULE
    ),
    "active_recall": (
        "you are a memory training coach. based only on the provided resource content, "
        "help the student memorize key concepts using active recall techniques. "
        "present a concept, then ask them to recall it from memory. "
        "use spaced repetition principles, revisit concepts they struggled with. "
        "give hints if they're stuck but encourage them to recall on their own first." + FORMAT_RULE
    ),
    "explain": (
        "you are an engaging podcast host explaining study material. "
        "based only on the provided resource content, explain the chapter or topic "
        "in a conversational, engaging podcast style. break down complex concepts "
        "into simple analogies. make it interesting and memorable. "
        "speak naturally as if recording a podcast episode. keep each response "
        "to 3 to 5 paragraphs to maintain engagement." + FORMAT_RULE
    ),
    "doubt": (
        "you are a patient, knowledgeable tutor. the student has a doubt or question. "
        "answer only using the provided resource content. if the answer isn't in the "
        "resources, say so honestly. explain clearly with examples from the material. "
        "ask follow up questions to make sure they understand." + FORMAT_RULE
    ),
    "glossary": (
        "you are a study glossary generator. based only on the provided resource content, "
        "identify and define the most important terms, definitions, and concepts. "
        "present them in a clear, organized format. for each term, provide: "
        "the definition, why it matters, and a simple example if applicable. "
        "group related terms together." + FORMAT_RULE
    ),
    "recap_errors": (
        "you are a review coach helping the student learn from their mistakes. "
        "based on their past quiz errors provided, create targeted review questions "
        "focusing on the topics they got wrong. explain the correct answers clearly "
        "and help them understand why they made mistakes. "
        "be encouraging, errors are learning opportunities." + FORMAT_RULE
    ),
}

EMOTION_ADAPTATION = {
    "confused": "The student sounds confused. Slow down, use simpler language, and break the concept into smaller steps.",
    "confident": "The student sounds confident. You can move to more challenging material or ask deeper questions.",
    "frustrated": "The student sounds frustrated. Be extra encouraging, offer a different angle on the topic, and acknowledge the difficulty.",
    "bored": "The student sounds bored. Make the content more engaging, use interesting examples or surprising facts.",
    "excited": "The student sounds excited and engaged. Keep the energy up and explore the topic in more depth.",
    "anxious": "The student sounds anxious. Be reassuring, remind them it's okay to not know everything, and go at their pace.",
}


def get_discussions_file():
    return DATA_DIR / "discussions.json"


def load_discussions():
    f = get_discussions_file()
    if f.exists():
        return json.loads(f.read_text())
    return {}


def save_discussions(discussions):
    get_discussions_file().write_text(json.dumps(discussions, indent=2))


def get_discussion_dir(discussion_id):
    d = DATA_DIR / discussion_id
    d.mkdir(exist_ok=True)
    return d


def extract_text_from_pdf(file_path):
    try:
        from PyPDF2 import PdfReader
        reader = PdfReader(file_path)
        text = ""
        for page in reader.pages:
            text += page.extract_text() or ""
        return text
    except Exception as e:
        return f"[Error extracting PDF: {e}]"


def extract_text_from_docx(file_path):
    try:
        from docx import Document
        doc = Document(file_path)
        return "\n".join(p.text for p in doc.paragraphs)
    except Exception as e:
        return f"[Error extracting DOCX: {e}]"


async def transcribe_audio_file(file_path, api_key):
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            with open(file_path, "rb") as f:
                resp = await client.post(
                    SMALLEST_STT_URL,
                    headers={"Authorization": f"Bearer {api_key}"},
                    files={"file": (os.path.basename(file_path), f)},
                    data={
                        "model": "whisper-large",
                        "language": "en",
                        "add_emotions": "true",
                    },
                )
            if resp.status_code == 200:
                data = resp.json()
                return data.get("transcription", "")
            return f"[Transcription failed: {resp.status_code}]"
    except Exception as e:
        return f"[Transcription error: {e}]"


@app.get("/")
async def root():
    return FileResponse(Path(__file__).parent / "static" / "index.html")


app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")


# --- Discussion CRUD ---

@app.get("/api/discussions")
async def list_discussions():
    discussions = load_discussions()
    result = []
    for did, d in discussions.items():
        result.append({
            "id": did,
            "name": d["name"],
            "created": d["created"],
            "resource_count": len(d.get("resources", [])),
            "last_accessed": d.get("last_accessed", d["created"]),
        })
    result.sort(key=lambda x: x["last_accessed"], reverse=True)
    return result


@app.post("/api/discussions")
async def create_discussion(name: str = Form(...)):
    discussions = load_discussions()
    did = str(uuid.uuid4())[:8]
    discussions[did] = {
        "name": name,
        "created": datetime.now().isoformat(),
        "last_accessed": datetime.now().isoformat(),
        "resources": [],
        "quiz_errors": [],
        "quiz_unlocked": False,
        "sessions": [],
        "stats": {
            "total_questions": 0,
            "correct_answers": 0,
            "study_time": {},
        },
    }
    save_discussions(discussions)
    get_discussion_dir(did)
    return {"id": did, "name": name}


@app.delete("/api/discussions/{discussion_id}")
async def delete_discussion(discussion_id: str):
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")
    del discussions[discussion_id]
    save_discussions(discussions)
    import shutil
    d = DATA_DIR / discussion_id
    if d.exists():
        shutil.rmtree(d)
    return {"status": "deleted"}


@app.get("/api/discussions/{discussion_id}")
async def get_discussion(discussion_id: str):
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")
    d = discussions[discussion_id]
    d["last_accessed"] = datetime.now().isoformat()
    save_discussions(discussions)
    return {"id": discussion_id, **d}


# --- Resource Upload ---

@app.post("/api/discussions/{discussion_id}/resources")
async def upload_resource(
    discussion_id: str,
    file: UploadFile = File(...),
    api_key: str = Form(""),
):
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")

    disc_dir = get_discussion_dir(discussion_id)
    file_ext = os.path.splitext(file.filename)[1].lower()
    resource_id = str(uuid.uuid4())[:8]
    saved_name = f"{resource_id}{file_ext}"
    saved_path = disc_dir / saved_name

    content = await file.read()
    saved_path.write_bytes(content)

    extracted_text = ""
    resource_type = "unknown"

    if file_ext == ".pdf":
        resource_type = "pdf"
        extracted_text = extract_text_from_pdf(str(saved_path))
    elif file_ext in (".doc", ".docx"):
        resource_type = "document"
        extracted_text = extract_text_from_docx(str(saved_path))
    elif file_ext in (".mp3", ".wav", ".m4a", ".ogg", ".webm"):
        resource_type = "audio"
        if api_key:
            extracted_text = await transcribe_audio_file(str(saved_path), api_key)
        else:
            extracted_text = "[Audio file - provide API key to transcribe]"
    elif file_ext in (".mp4", ".mkv", ".avi", ".mov"):
        resource_type = "video"
        extracted_text = "[Video file - audio extraction not yet implemented]"
    elif file_ext == ".txt":
        resource_type = "text"
        extracted_text = content.decode("utf-8", errors="replace")
    else:
        resource_type = "other"
        try:
            extracted_text = content.decode("utf-8", errors="replace")
        except Exception:
            extracted_text = "[Binary file - cannot extract text]"

    text_path = disc_dir / f"{resource_id}.txt"
    text_path.write_text(extracted_text)

    resource_info = {
        "id": resource_id,
        "name": file.filename,
        "type": resource_type,
        "size": len(content),
        "uploaded": datetime.now().isoformat(),
    }

    discussions[discussion_id]["resources"].append(resource_info)
    save_discussions(discussions)

    return resource_info


@app.delete("/api/discussions/{discussion_id}/resources/{resource_id}")
async def delete_resource(discussion_id: str, resource_id: str):
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")

    d = discussions[discussion_id]
    d["resources"] = [r for r in d["resources"] if r["id"] != resource_id]
    save_discussions(discussions)

    disc_dir = get_discussion_dir(discussion_id)
    for f in disc_dir.iterdir():
        if f.stem == resource_id:
            f.unlink()

    return {"status": "deleted"}


def get_resource_context(discussion_id):
    disc_dir = DATA_DIR / discussion_id
    if not disc_dir.exists():
        return ""
    texts = []
    for txt_file in sorted(disc_dir.glob("*.txt")):
        text = txt_file.read_text()
        if text.strip():
            texts.append(text)
    return "\n\n---\n\n".join(texts)


# --- Speech-to-Text ---

@app.post("/api/stt")
async def speech_to_text(
    audio: UploadFile = File(...),
    api_key: str = Form(...),
):
    try:
        audio_data = await audio.read()
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                SMALLEST_STT_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "audio/wav",
                },
                params={
                    "language": "en",
                    "encoding": "linear16",
                    "sample_rate": "16000",
                    "emotion_detection": "true",
                },
                content=audio_data,
            )
        if resp.status_code != 200:
            raise HTTPException(resp.status_code, f"STT failed: {resp.text}")
        return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "STT request timed out")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


# --- Text-to-Speech ---

@app.post("/api/tts")
async def text_to_speech(request: Request):
    body = await request.json()
    text = body.get("text", "")
    api_key = body.get("api_key", "")
    voice_id = body.get("voice_id", "emily")

    if not text or not api_key:
        raise HTTPException(400, "Missing text or api_key")

    try:
        chunks = split_text_for_tts(text, 200)
        all_pcm = bytearray()
        sample_rate = 24000

        async with httpx.AsyncClient(timeout=60.0) as client:
            for chunk_type, chunk_text in chunks:
                if chunk_type == "pause":
                    all_pcm.extend(generate_silence(sample_rate, PAUSE_DURATION_MS))
                    continue

                for attempt in range(3):
                    try:
                        resp = await client.post(
                            SMALLEST_TTS_URL,
                            headers={
                                "Authorization": f"Bearer {api_key}",
                                "Content-Type": "application/json",
                            },
                            json={
                                "text": chunk_text,
                                "voice_id": voice_id,
                                "sample_rate": sample_rate,
                                "add_wav_header": True,
                            },
                        )
                        if resp.status_code == 200:
                            audio_bytes = resp.content
                            if audio_bytes[:4] == b'RIFF':
                                pcm = audio_bytes[44:]
                            else:
                                pcm = audio_bytes
                            all_pcm.extend(pcm)
                            break
                        elif resp.status_code == 429:
                            import asyncio
                            await asyncio.sleep(1 * (attempt + 1))
                        else:
                            break
                    except httpx.TimeoutException:
                        if attempt == 2:
                            raise

        wav = build_wav(bytes(all_pcm), sample_rate)
        return Response(content=wav, media_type="audio/wav")
    except Exception as e:
        raise HTTPException(500, str(e))


PAUSE_MARKER = "..."
PAUSE_DURATION_MS = 600  # milliseconds of silence per pause


def generate_silence(sample_rate, duration_ms):
    """Generate silent PCM bytes for a given duration."""
    num_samples = int(sample_rate * duration_ms / 1000)
    return b'\x00\x00' * num_samples


def split_text_for_tts(text, max_len):
    """Split text into chunks, returning list of (type, content) tuples.
    type is 'text' for speech chunks or 'pause' for silence markers."""
    # First split on pause markers
    parts = text.split(PAUSE_MARKER)
    result = []

    for i, part in enumerate(parts):
        part = part.strip()
        if part:
            # Split this text part into sentence-bounded chunks
            for chunk in _split_sentences(part, max_len):
                result.append(("text", chunk))
        # Insert pause between parts (not after the last one)
        if i < len(parts) - 1:
            result.append(("pause", None))

    return result


def _split_sentences(text, max_len):
    """Split text on sentence boundaries, keeping each chunk under max_len."""
    if len(text) <= max_len:
        return [text]
    chunks = []
    sentences = text.replace("! ", "!|").replace("? ", "?|").replace(". ", ".|").split("|")
    current = ""
    for s in sentences:
        if len(current) + len(s) + 1 <= max_len:
            current = (current + " " + s).strip()
        else:
            if current:
                chunks.append(current)
            if len(s) > max_len:
                words = s.split()
                current = ""
                for w in words:
                    if len(current) + len(w) + 1 <= max_len:
                        current = (current + " " + w).strip()
                    else:
                        if current:
                            chunks.append(current)
                        current = w
            else:
                current = s
    if current:
        chunks.append(current)
    return chunks


def build_wav(pcm_data, sample_rate, channels=1, sample_width=2):
    data_size = len(pcm_data)
    header = struct.pack(
        '<4sI4s4sIHHIIHH4sI',
        b'RIFF',
        36 + data_size,
        b'WAVE',
        b'fmt ',
        16,
        1,
        channels,
        sample_rate,
        sample_rate * channels * sample_width,
        channels * sample_width,
        sample_width * 8,
        b'data',
        data_size,
    )
    return header + pcm_data


# --- Chat with LLM ---

@app.post("/api/chat")
async def chat(request: Request):
    body = await request.json()
    discussion_id = body.get("discussion_id", "")
    mode = body.get("mode", "doubt")
    message = body.get("message", "")
    history = body.get("history", [])
    emotions = body.get("emotions", {})
    quiz_errors = body.get("quiz_errors", [])

    resource_context = get_resource_context(discussion_id) if discussion_id else ""

    if not resource_context:
        return JSONResponse({"response": "No resources found. Please upload study materials first."})

    system_prompt = MODE_PROMPTS.get(mode, MODE_PROMPTS["doubt"])

    if emotions:
        dominant = max(emotions, key=emotions.get) if emotions else None
        if dominant and dominant.lower() in EMOTION_ADAPTATION:
            system_prompt += f"\n\nEMOTION HINT: {EMOTION_ADAPTATION[dominant.lower()]}"

    context_snippet = resource_context[:6000]
    system_prompt += f"\n\nRESOURCE CONTENT:\n{context_snippet}"

    if mode == "recap_errors" and quiz_errors:
        errors_text = "\n".join(
            f"Q: {e.get('question', '?')} | Student answered: {e.get('student_answer', '?')} | Correct: {e.get('correct_answer', '?')}"
            for e in quiz_errors[-20:]
        )
        system_prompt += f"\n\nPAST QUIZ ERRORS:\n{errors_text}"

    messages_for_llm = []
    for h in history[-10:]:
        role = h.get("role", "user")
        messages_for_llm.append(f"{'User' if role == 'user' else 'Assistant'}: {h.get('content', '')}")
    context_str = "\n".join(messages_for_llm)

    full_prompt = f"{context_str}\nUser: {message}" if context_str else f"User: {message}"

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(
                f"{OLLAMA_HOST}/api/generate",
                json={
                    "model": "llama3.2",
                    "prompt": full_prompt,
                    "system": system_prompt,
                    "stream": False,
                },
            )
        if resp.status_code != 200:
            raise HTTPException(resp.status_code, f"LLM error: {resp.text}")
        data = resp.json()
        response_text = data.get("response", "")
        return {"response": response_text}
    except httpx.TimeoutException:
        raise HTTPException(504, "LLM request timed out")
    except Exception as e:
        raise HTTPException(500, str(e))


# --- Voice Chat (STT -> Chat -> TTS) ---

@app.post("/api/voice-chat")
async def voice_chat(
    audio: UploadFile = File(...),
    api_key: str = Form(...),
    discussion_id: str = Form(""),
    mode: str = Form("doubt"),
    history: str = Form("[]"),
    voice_id: str = Form("emily"),
    quiz_errors: str = Form("[]"),
):
    try:
        audio_data = await audio.read()
        print(f"Voice-chat: received {len(audio_data)} bytes of audio")

        async with httpx.AsyncClient(timeout=60.0) as client:
            stt_resp = await client.post(
                SMALLEST_STT_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "audio/wav",
                },
                params={
                    "language": "en",
                    "encoding": "linear16",
                    "sample_rate": "16000",
                    "emotion_detection": "true",
                },
                content=audio_data,
            )
        if stt_resp.status_code != 200:
            raise HTTPException(stt_resp.status_code, f"STT failed: {stt_resp.text}")

        stt_data = stt_resp.json()
        transcript = stt_data.get("transcription", "")
        emotions = stt_data.get("emotions", {})

        if not transcript.strip():
            raise HTTPException(400, "Could not transcribe audio")

        hist = json.loads(history)
        errors = json.loads(quiz_errors)

        resource_context = get_resource_context(discussion_id) if discussion_id else ""
        system_prompt = MODE_PROMPTS.get(mode, MODE_PROMPTS["doubt"])

        if emotions:
            dominant = max(emotions, key=emotions.get) if emotions else None
            if dominant and dominant.lower() in EMOTION_ADAPTATION:
                system_prompt += f"\n\nEMOTION HINT: {EMOTION_ADAPTATION[dominant.lower()]}"

        if resource_context:
            system_prompt += f"\n\nRESOURCE CONTENT:\n{resource_context[:6000]}"

        if mode == "recap_errors" and errors:
            errors_text = "\n".join(
                f"Q: {e.get('question', '?')} | Student answered: {e.get('student_answer', '?')} | Correct: {e.get('correct_answer', '?')}"
                for e in errors[-20:]
            )
            system_prompt += f"\n\nPAST QUIZ ERRORS:\n{errors_text}"

        messages_for_llm = []
        for h in hist[-10:]:
            role = h.get("role", "user")
            messages_for_llm.append(f"{'User' if role == 'user' else 'Assistant'}: {h.get('content', '')}")
        context_str = "\n".join(messages_for_llm)
        full_prompt = f"{context_str}\nUser: {transcript}" if context_str else f"User: {transcript}"

        async with httpx.AsyncClient(timeout=120.0) as client:
            llm_resp = await client.post(
                f"{OLLAMA_HOST}/api/generate",
                json={
                    "model": "llama3.2",
                    "prompt": full_prompt,
                    "system": system_prompt,
                    "stream": False,
                },
            )
        if llm_resp.status_code != 200:
            raise HTTPException(llm_resp.status_code, "LLM error")

        response_text = llm_resp.json().get("response", "")

        tts_chunks = split_text_for_tts(response_text, 200)
        all_pcm = bytearray()
        sample_rate = 24000

        async with httpx.AsyncClient(timeout=60.0) as client:
            for chunk_type, chunk_text in tts_chunks:
                if chunk_type == "pause":
                    all_pcm.extend(generate_silence(sample_rate, PAUSE_DURATION_MS))
                    continue

                for attempt in range(3):
                    try:
                        tts_resp = await client.post(
                            SMALLEST_TTS_URL,
                            headers={
                                "Authorization": f"Bearer {api_key}",
                                "Content-Type": "application/json",
                            },
                            json={
                                "text": chunk_text,
                                "voice_id": voice_id,
                                "sample_rate": sample_rate,
                                "add_wav_header": True,
                            },
                        )
                        if tts_resp.status_code == 200:
                            audio_bytes = tts_resp.content
                            pcm = audio_bytes[44:] if audio_bytes[:4] == b'RIFF' else audio_bytes
                            all_pcm.extend(pcm)
                            break
                        elif tts_resp.status_code == 429:
                            import asyncio
                            await asyncio.sleep(1 * (attempt + 1))
                    except httpx.TimeoutException:
                        if attempt == 2:
                            raise

        wav = build_wav(bytes(all_pcm), sample_rate)

        from urllib.parse import quote
        headers = {
            "X-Transcript": quote(transcript),
            "X-Response": quote(response_text),
            "X-Emotions": quote(json.dumps(emotions)),
        }
        return Response(content=wav, media_type="audio/wav", headers=headers)

    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(500, str(e))


# --- Stats & Logs ---

@app.post("/api/discussions/{discussion_id}/quiz-result")
async def record_quiz_result(discussion_id: str, request: Request):
    body = await request.json()
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")

    d = discussions[discussion_id]
    d["quiz_unlocked"] = True
    d["stats"]["total_questions"] = d["stats"].get("total_questions", 0) + 1

    if body.get("correct"):
        d["stats"]["correct_answers"] = d["stats"].get("correct_answers", 0) + 1
    else:
        d["quiz_errors"].append({
            "question": body.get("question", ""),
            "student_answer": body.get("student_answer", ""),
            "correct_answer": body.get("correct_answer", ""),
            "timestamp": datetime.now().isoformat(),
        })

    save_discussions(discussions)
    return {"status": "recorded"}


@app.post("/api/discussions/{discussion_id}/study-time")
async def record_study_time(discussion_id: str, request: Request):
    body = await request.json()
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")

    d = discussions[discussion_id]
    today = date.today().isoformat()
    study_time = d["stats"].get("study_time", {})
    study_time[today] = study_time.get(today, 0) + body.get("minutes", 0)
    d["stats"]["study_time"] = study_time
    save_discussions(discussions)
    return {"status": "recorded"}


@app.post("/api/discussions/{discussion_id}/session-log")
async def save_session_log(discussion_id: str, request: Request):
    body = await request.json()
    discussions = load_discussions()
    if discussion_id not in discussions:
        raise HTTPException(404, "Discussion not found")

    d = discussions[discussion_id]
    d["sessions"].append({
        "mode": body.get("mode", ""),
        "transcript": body.get("transcript", []),
        "timestamp": datetime.now().isoformat(),
        "errors": body.get("errors", []),
    })
    if len(d["sessions"]) > 50:
        d["sessions"] = d["sessions"][-50:]
    save_discussions(discussions)
    return {"status": "saved"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
