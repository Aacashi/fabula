const app = {
  // State
  currentPage: 'home',
  currentDiscussion: null,
  currentMode: null,
  discussions: [],
  conversationHistory: [],
  quizErrors: [],
  quizUnlocked: false,
  isRecording: false,
  mediaRecorder: null,
  audioChunks: [],
  audioContext: null,
  analyserNode: null,
  blob: null,
  studyStartTime: null,
  isProcessing: false,
  currentAudio: null,
  stopped: false,

  // Settings
  apiKey: '',
  voiceId: 'emily',

  // Voice-enabled modes (user can talk)
  voiceModes: ['quiz_me', 'active_recall', 'doubt', 'recap_errors'],
  // Non-voice modes (listen/read only)
  noVoiceModes: ['explain', 'glossary'],

  init() {
    this.loadSettings();
    this.bindEvents();
    this.loadDiscussions();
  },

  loadSettings() {
    this.apiKey = localStorage.getItem('fabula_api_key') || '';
    this.voiceId = localStorage.getItem('fabula_voice') || 'emily';
    // Apply saved dark mode
    if (localStorage.getItem('fabula_dark_mode') === 'true') {
      document.body.classList.add('dark');
    }
    this.updateDarkModeIcon();
  },

  saveSettings() {
    localStorage.setItem('fabula_api_key', this.apiKey);
    localStorage.setItem('fabula_voice', this.voiceId);
  },

  bindEvents() {
    // Home page
    document.getElementById('btn-new-discussion').addEventListener('click', () => this.showModal('new-discussion-modal'));
    document.getElementById('btn-settings').addEventListener('click', () => {
      document.getElementById('input-api-key').value = this.apiKey;
      document.getElementById('select-voice').value = this.voiceId;
      this.showModal('settings-modal');
    });

    // Dark mode
    document.getElementById('btn-dark-mode').addEventListener('click', () => this.toggleDarkMode());

    // Settings
    document.getElementById('btn-save-settings').addEventListener('click', () => {
      this.apiKey = document.getElementById('input-api-key').value.trim();
      this.voiceId = document.getElementById('select-voice').value;
      this.saveSettings();
      this.hideModal('settings-modal');
    });

    // New discussion
    document.getElementById('btn-create-discussion').addEventListener('click', () => this.createDiscussion());

    // Modal close buttons
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => this.hideModal(btn.dataset.close));
    });

    // Discussion page
    document.getElementById('btn-back').addEventListener('click', () => this.goHome());
    document.getElementById('btn-logs').addEventListener('click', () => this.toggleLogsPanel());
    document.getElementById('btn-close-logs').addEventListener('click', () => this.hideLogsPanel());
    document.getElementById('btn-add-resource').addEventListener('click', () => {
      document.getElementById('input-add-resource').click();
    });
    document.getElementById('input-add-resource').addEventListener('change', (e) => this.addResource(e));

    // Mode buttons
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!btn.disabled) this.switchMode(btn.dataset.mode);
      });
    });

    // Stop/Play AI button
    document.getElementById('btn-stop-ai').addEventListener('click', () => this.toggleAudio());

    // Voice controls
    document.getElementById('btn-record').addEventListener('click', () => this.startRecording());
    document.getElementById('btn-stop-record').addEventListener('click', () => this.stopRecording());

    // Text controls
    document.getElementById('btn-send').addEventListener('click', () => this.sendTextMessage());
    document.getElementById('input-message').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.sendTextMessage();
    });

    // Window resize for blob
    window.addEventListener('resize', () => {
      if (this.blob) this.blob.resize();
    });

    // Resizable sidebar handles
    this.initResizeHandles();
  },

  initResizeHandles() {
    const body = document.querySelector('.discussion-body');
    const leftPane = document.getElementById('resources-pane');
    const rightPane = document.getElementById('transcript-area');
    const leftHandle = document.getElementById('resize-left');
    const rightHandle = document.getElementById('resize-right');

    let dragging = null; // 'left' or 'right'
    let startX = 0;
    let startWidth = 0;

    const onMouseDown = (side, e) => {
      dragging = side;
      startX = e.clientX;
      startWidth = side === 'left' ? leftPane.offsetWidth : rightPane.offsetWidth;
      document.body.classList.add('resizing');
      (side === 'left' ? leftHandle : rightHandle).classList.add('dragging');
      e.preventDefault();
    };

    const onMouseMove = (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (dragging === 'left') {
        const newW = Math.max(120, Math.min(500, startWidth + dx));
        leftPane.style.width = newW + 'px';
        leftPane.style.minWidth = newW + 'px';
      } else {
        const newW = Math.max(180, Math.min(600, startWidth - dx));
        rightPane.style.width = newW + 'px';
        rightPane.style.minWidth = newW + 'px';
      }
      if (this.blob) this.blob.resize();
    };

    const onMouseUp = () => {
      if (!dragging) return;
      document.body.classList.remove('resizing');
      leftHandle.classList.remove('dragging');
      rightHandle.classList.remove('dragging');
      dragging = null;
    };

    leftHandle.addEventListener('mousedown', (e) => onMouseDown('left', e));
    rightHandle.addEventListener('mousedown', (e) => onMouseDown('right', e));
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  },

  // --- Discussions ---

  async loadDiscussions() {
    try {
      const resp = await fetch('/api/discussions');
      this.discussions = await resp.json();
      this.renderDiscussions();
    } catch (e) {
      console.error('Failed to load discussions:', e);
    }
  },

  renderDiscussions() {
    const list = document.getElementById('discussions-list');
    if (this.discussions.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <span class="material-icons empty-icon">menu_book</span>
          <p>No discussions yet.<br>Tap + to start studying!</p>
        </div>`;
      return;
    }
    list.innerHTML = this.discussions.map(d => `
      <div class="discussion-item" data-id="${d.id}">
        <span class="disc-name">${this.escapeHtml(d.name)}</span>
        <span class="disc-meta">${d.resource_count} file${d.resource_count !== 1 ? 's' : ''}</span>
        <button class="icon-btn small disc-delete" data-id="${d.id}" title="Delete">
          <span class="material-icons" style="font-size:16px">delete</span>
        </button>
      </div>
    `).join('');

    list.querySelectorAll('.discussion-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.disc-delete')) return;
        this.openDiscussion(item.dataset.id);
      });
    });

    list.querySelectorAll('.disc-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm('Delete this discussion?')) {
          await fetch(`/api/discussions/${btn.dataset.id}`, { method: 'DELETE' });
          this.loadDiscussions();
        }
      });
    });
  },

  async createDiscussion() {
    const name = document.getElementById('input-discussion-name').value.trim();
    const files = document.getElementById('input-resource-file').files;

    if (!name) return alert('Please enter a discussion name.');
    if (files.length === 0) return alert('Please upload at least one source file.');
    if (!this.apiKey) return alert('Please set your API key in Settings first.');

    const btn = document.getElementById('btn-create-discussion');
    const progress = document.getElementById('upload-progress');
    btn.disabled = true;
    progress.classList.remove('hidden');

    try {
      // Create discussion
      const formData = new FormData();
      formData.append('name', name);
      const resp = await fetch('/api/discussions', { method: 'POST', body: formData });
      const disc = await resp.json();

      // Upload each file
      const fill = progress.querySelector('.progress-fill');
      const text = progress.querySelector('.progress-text');
      for (let i = 0; i < files.length; i++) {
        fill.style.width = `${((i + 1) / files.length) * 100}%`;
        text.textContent = `Uploading ${files[i].name}...`;
        const fd = new FormData();
        fd.append('file', files[i]);
        fd.append('api_key', this.apiKey);
        await fetch(`/api/discussions/${disc.id}/resources`, { method: 'POST', body: fd });
      }

      this.hideModal('new-discussion-modal');
      document.getElementById('input-discussion-name').value = '';
      document.getElementById('input-resource-file').value = '';
      await this.loadDiscussions();
      this.openDiscussion(disc.id);
    } catch (e) {
      alert('Error creating discussion: ' + e.message);
    } finally {
      btn.disabled = false;
      progress.classList.add('hidden');
    }
  },

  async openDiscussion(id) {
    try {
      const resp = await fetch(`/api/discussions/${id}`);
      this.currentDiscussion = await resp.json();
      this.conversationHistory = [];
      this.quizErrors = this.currentDiscussion.quiz_errors || [];
      this.quizUnlocked = this.currentDiscussion.quiz_unlocked || false;
      this.studyStartTime = Date.now();

      document.getElementById('discussion-title').textContent = this.currentDiscussion.name;
      this.renderResources();
      this.updateRecapLock();
      this.showPage('discussion');

      // Init blob
      setTimeout(() => {
        const canvas = document.getElementById('blob-canvas');
        this.blob = new BlobVisualizer(canvas);
        this.blob.setActive(false);
        this.setBlobStatus('Select a mode to begin');
      }, 100);
    } catch (e) {
      alert('Error opening discussion: ' + e.message);
    }
  },

  renderResources() {
    const list = document.getElementById('resources-list');
    const resources = this.currentDiscussion?.resources || [];
    if (resources.length === 0) {
      list.innerHTML = '<p class="hint" style="padding:8px">No resources yet.</p>';
      return;
    }
    const icons = { pdf: 'picture_as_pdf', document: 'description', audio: 'audiotrack', video: 'videocam', text: 'article', other: 'insert_drive_file' };
    list.innerHTML = resources.map(r => `
      <div class="resource-item">
        <span class="material-icons">${icons[r.type] || icons.other}</span>
        <span class="res-name" title="${this.escapeHtml(r.name)}">${this.escapeHtml(r.name)}</span>
        <button class="icon-btn small res-delete" data-id="${r.id}" title="Remove">
          <span class="material-icons" style="font-size:14px">close</span>
        </button>
      </div>
    `).join('');

    list.querySelectorAll('.res-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        await fetch(`/api/discussions/${this.currentDiscussion.id}/resources/${btn.dataset.id}`, { method: 'DELETE' });
        this.currentDiscussion.resources = this.currentDiscussion.resources.filter(r => r.id !== btn.dataset.id);
        this.renderResources();
      });
    });
  },

  async addResource(e) {
    const files = e.target.files;
    if (!files.length || !this.currentDiscussion) return;
    for (const file of files) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('api_key', this.apiKey);
      try {
        const resp = await fetch(`/api/discussions/${this.currentDiscussion.id}/resources`, {
          method: 'POST', body: fd,
        });
        const resource = await resp.json();
        this.currentDiscussion.resources.push(resource);
      } catch (err) {
        alert('Upload failed: ' + err.message);
      }
    }
    this.renderResources();
    e.target.value = '';
  },

  updateRecapLock() {
    const recapBtn = document.querySelector('[data-mode="recap_errors"]');
    if (this.quizUnlocked) {
      recapBtn.disabled = false;
      const lock = recapBtn.querySelector('.lock-badge');
      if (lock) lock.style.display = 'none';
    }
  },

  // --- Mode Switching ---

  switchMode(mode) {
    // Stop any playing audio immediately
    this.stopAudio();

    // Save current session before switching
    if (this.currentMode && this.conversationHistory.length > 0 && this.currentDiscussion) {
      fetch(`/api/discussions/${this.currentDiscussion.id}/session-log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: this.currentMode,
          transcript: this.conversationHistory,
        }),
      }).catch(console.error);
    }

    // Reset stopped flag for new mode
    this.stopped = false;
    this.currentMode = mode;
    this.conversationHistory = [];

    // Update active button
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    // Show stop button and reset to pause icon
    const stopBtn = document.getElementById('btn-stop-ai');
    stopBtn.classList.remove('hidden');
    stopBtn.querySelector('.material-icons').textContent = 'pause';
    stopBtn.querySelector('.mode-label').textContent = 'Stop';

    // Update blob
    if (this.blob) {
      this.blob.setActive(true);
      this.blob.setState('idle');
    }

    // Show/hide voice vs text controls
    const isVoice = this.voiceModes.includes(mode);
    document.getElementById('voice-controls').classList.toggle('hidden', !isVoice);
    document.getElementById('text-controls').classList.toggle('hidden', isVoice);

    // Clear transcript
    document.getElementById('transcript-content').innerHTML = '';

    // Mode-specific initialization
    if (mode === 'explain') {
      this.setBlobStatus('Generating explanation...');
      this.startExplainMode();
    } else if (mode === 'glossary') {
      this.setBlobStatus('Building glossary...');
      this.startGlossaryMode();
    } else if (mode === 'quiz_me') {
      this.setBlobStatus('Preparing quiz...');
      this.startQuizMode();
    } else if (mode === 'active_recall') {
      this.setBlobStatus('Ready for active recall');
      this.startActiveRecallMode();
    } else if (mode === 'doubt') {
      this.setBlobStatus('Ask your question');
    } else if (mode === 'recap_errors') {
      this.setBlobStatus('Reviewing past errors...');
      this.startRecapMode();
    }
  },

  // --- Auto-start modes ---

  async startExplainMode() {
    if (this.blob) this.blob.setState('thinking');
    const resp = await this.chatWithLLM('Start explaining the key concepts from the study material like an engaging podcast host. Begin from the beginning.');
    if (resp) {
      this.addTranscriptMessage('assistant', resp);
      await this.speakResponse(resp);
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Explanation complete');
  },

  async startGlossaryMode() {
    if (this.blob) this.blob.setState('thinking');
    const resp = await this.chatWithLLM('Generate a comprehensive glossary of all important terms, definitions, and key concepts from the study material.');
    if (resp) {
      this.addTranscriptMessage('assistant', resp);
      await this.speakResponse(resp);
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Glossary generated');
  },

  async startQuizMode() {
    if (this.blob) this.blob.setState('thinking');
    const resp = await this.chatWithLLM('Start a quiz. Ask me the first question based on the study material.');
    if (resp) {
      this.addTranscriptMessage('assistant', resp);
      await this.speakResponse(resp);
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Your turn - answer the question');
  },

  async startActiveRecallMode() {
    if (this.blob) this.blob.setState('thinking');
    const resp = await this.chatWithLLM('Begin an active recall session. Present the first key concept for me to recall from memory.');
    if (resp) {
      this.addTranscriptMessage('assistant', resp);
      await this.speakResponse(resp);
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Try to recall from memory');
  },

  async startRecapMode() {
    if (this.blob) this.blob.setState('thinking');
    const resp = await this.chatWithLLM('Review my past quiz errors and help me understand what I got wrong. Start with the most recent mistakes.');
    if (resp) {
      this.addTranscriptMessage('assistant', resp);
      await this.speakResponse(resp);
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Your turn');
  },

  // --- Recording ---

  async startRecording() {
    if (this.isProcessing) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.audioChunks = [];
      this.mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.audioChunks.push(e.data);
      };

      this.mediaRecorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        this.processRecording();
      };

      // Audio level for blob
      this.audioContext = new AudioContext();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      source.connect(this.analyserNode);
      this.monitorAudioLevel();

      this.mediaRecorder.start();
      this.isRecording = true;

      document.getElementById('btn-record').classList.add('hidden');
      document.getElementById('btn-stop-record').classList.remove('hidden');

      if (this.blob) this.blob.setState('listening');
      this.setBlobStatus('Listening...');
    } catch (e) {
      alert('Microphone access denied. Please allow microphone access.');
    }
  },

  stopRecording() {
    if (this.mediaRecorder && this.isRecording) {
      this.mediaRecorder.stop();
      this.isRecording = false;
      document.getElementById('btn-record').classList.remove('hidden');
      document.getElementById('btn-stop-record').classList.add('hidden');
    }
  },

  monitorAudioLevel() {
    if (!this.isRecording || !this.analyserNode) return;
    const data = new Uint8Array(this.analyserNode.frequencyBinCount);
    this.analyserNode.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    const avg = sum / data.length / 255;
    if (this.blob) this.blob.setAudioLevel(avg);
    requestAnimationFrame(() => this.monitorAudioLevel());
  },

  async processRecording() {
    this.isProcessing = true;
    if (this.blob) this.blob.setState('thinking');
    this.setBlobStatus('Processing...');

    try {
      const webmBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
      const wavBlob = await this.convertToWav(webmBlob);

      if (wavBlob.size < 5000) {
        this.setBlobStatus('Recording too short. Try again.');
        this.isProcessing = false;
        if (this.blob) this.blob.setState('idle');
        return;
      }

      await this.sendVoiceMessage(wavBlob);
    } catch (e) {
      console.error('Recording processing error:', e);
      this.setBlobStatus('Error processing recording');
    }
    this.isProcessing = false;
  },

  async convertToWav(webmBlob) {
    // Decode at native sample rate first
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const arrayBuffer = await webmBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    await ctx.close();

    // Resample to 16kHz using OfflineAudioContext
    const targetRate = 16000;
    const duration = audioBuffer.duration;
    const offlineCtx = new OfflineAudioContext(1, Math.ceil(duration * targetRate), targetRate);
    const source = offlineCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(offlineCtx.destination);
    source.start(0);
    const resampled = await offlineCtx.startRendering();
    const channelData = resampled.getChannelData(0);

    // Convert float32 to int16
    const samples = new Int16Array(channelData.length);
    for (let i = 0; i < channelData.length; i++) {
      const s = Math.max(-1, Math.min(1, channelData[i]));
      samples[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }

    // Build WAV file
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);       // PCM
    view.setUint16(22, 1, true);       // mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);       // block align
    view.setUint16(34, 16, true);      // bits per sample
    writeString(36, 'data');
    view.setUint32(40, samples.length * 2, true);

    for (let i = 0; i < samples.length; i++) {
      view.setInt16(44 + i * 2, samples[i], true);
    }

    return new Blob([buffer], { type: 'audio/wav' });
  },

  // --- Messaging ---

  async sendVoiceMessage(wavBlob) {
    if (!this.apiKey) {
      alert('Please set your Smallest.ai API key first.\nClick the Settings gear (bottom-right on home page).');
      this.isProcessing = false;
      if (this.blob) this.blob.setState('idle');
      this.setBlobStatus('Set API key in Settings');
      return;
    }

    this.setBlobStatus('Transcribing...');
    if (this.blob) this.blob.setState('thinking');

    try {
      const formData = new FormData();
      formData.append('audio', wavBlob, 'audio.wav');
      formData.append('api_key', this.apiKey);
      formData.append('discussion_id', this.currentDiscussion.id);
      formData.append('mode', this.currentMode);
      formData.append('history', JSON.stringify(this.conversationHistory));
      formData.append('voice_id', this.voiceId);
      formData.append('quiz_errors', JSON.stringify(this.quizErrors));

      const resp = await fetch('/api/voice-chat', { method: 'POST', body: formData });

      if (!resp.ok) {
        const errText = await resp.text();
        let errMsg = errText;
        try { errMsg = JSON.parse(errText).detail || errText; } catch {}
        console.error('Voice chat API error:', resp.status, errMsg);
        this.setBlobStatus('Error: ' + (errMsg.length > 80 ? errMsg.substring(0, 80) + '...' : errMsg));
        if (this.blob) this.blob.setState('idle');
        this.isProcessing = false;
        return;
      }

      const transcript = decodeURIComponent(resp.headers.get('X-Transcript') || '');
      const response = decodeURIComponent(resp.headers.get('X-Response') || '');
      const emotionsStr = resp.headers.get('X-Emotions');
      let emotions = {};
      try { emotions = JSON.parse(decodeURIComponent(emotionsStr || '{}')); } catch {}

      // Add to transcript
      this.addTranscriptMessage('user', transcript, emotions);
      this.conversationHistory.push({ role: 'user', content: transcript });
      this.addTranscriptMessage('assistant', response);
      this.conversationHistory.push({ role: 'assistant', content: response });

      // Track quiz results
      if (this.currentMode === 'quiz_me') {
        this.quizUnlocked = true;
        this.updateRecapLock();
        this.trackQuizAnswer(transcript, response);
      }

      // Play audio
      const audioBlob = await resp.blob();
      await this.playAudio(audioBlob);

      if (this.blob) this.blob.setState('idle');
      this.setBlobStatus('Your turn');
    } catch (e) {
      console.error('Voice chat error:', e);
      this.setBlobStatus('Connection error - check console');
      if (this.blob) this.blob.setState('idle');
    }
  },

  async sendTextMessage() {
    const input = document.getElementById('input-message');
    const message = input.value.trim();
    if (!message || this.isProcessing) return;
    input.value = '';

    this.isProcessing = true;
    this.addTranscriptMessage('user', message);
    this.conversationHistory.push({ role: 'user', content: message });

    if (this.blob) this.blob.setState('thinking');
    this.setBlobStatus('Thinking...');

    try {
      const resp = await this.chatWithLLM(message);
      if (resp) {
        this.addTranscriptMessage('assistant', resp);
        this.conversationHistory.push({ role: 'assistant', content: resp });

        if (this.currentMode === 'quiz_me') {
          this.quizUnlocked = true;
          this.updateRecapLock();
          this.trackQuizAnswer(message, resp);
        }

        // Speak the response if in a non-voice mode (explain/glossary)
        if (this.noVoiceModes.includes(this.currentMode)) {
          await this.speakResponse(resp);
        }
      }
    } catch (e) {
      console.error('Chat error:', e);
    }

    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus(this.noVoiceModes.includes(this.currentMode) ? 'Done' : 'Your turn');
    this.isProcessing = false;
  },

  async chatWithLLM(message) {
    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discussion_id: this.currentDiscussion?.id || '',
          mode: this.currentMode,
          message: message,
          history: this.conversationHistory,
          quiz_errors: this.quizErrors,
        }),
      });
      const data = await resp.json();
      return data.response;
    } catch (e) {
      console.error('LLM error:', e);
      return null;
    }
  },

  async speakResponse(text) {
    if (!this.apiKey || !text || this.stopped) return;
    if (this.blob) this.blob.setState('speaking');
    this.setBlobStatus('Speaking...');

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text,
          api_key: this.apiKey,
          voice_id: this.voiceId,
        }),
      });
      if (resp.ok && !this.stopped) {
        const audioBlob = await resp.blob();
        await this.playAudio(audioBlob);
      }
    } catch (e) {
      console.error('TTS error:', e);
    }

    if (!this.stopped && this.blob) this.blob.setState('idle');
  },

  toggleAudio() {
    if (this.stopped) {
      this.resumeAudio();
    } else {
      this.stopAudio();
    }
  },

  stopAudio() {
    this.stopped = true;
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    if (this.blob) this.blob.setState('idle');
    this.setBlobStatus('Paused');
    this.isProcessing = false;

    // Switch icon to play
    const btn = document.getElementById('btn-stop-ai');
    btn.querySelector('.material-icons').textContent = 'play_arrow';
    btn.querySelector('.mode-label').textContent = 'Play';
  },

  resumeAudio() {
    this.stopped = false;
    this.isProcessing = false;

    // Switch icon back to pause
    const btn = document.getElementById('btn-stop-ai');
    btn.querySelector('.material-icons').textContent = 'pause';
    btn.querySelector('.mode-label').textContent = 'Stop';

    // Re-trigger the current mode
    if (this.currentMode) {
      this.setBlobStatus('Resuming...');
      if (this.currentMode === 'explain') {
        this.startExplainMode();
      } else if (this.currentMode === 'glossary') {
        this.startGlossaryMode();
      } else if (this.currentMode === 'quiz_me') {
        this.startQuizMode();
      } else if (this.currentMode === 'active_recall') {
        this.startActiveRecallMode();
      } else if (this.currentMode === 'recap_errors') {
        this.startRecapMode();
      } else {
        this.setBlobStatus('Ready - ask your question');
      }
    }
  },

  async playAudio(audioBlob) {
    if (this.stopped) return;
    return new Promise((resolve) => {
      const url = URL.createObjectURL(audioBlob);
      const audio = new Audio(url);
      this.currentAudio = audio;

      if (this.blob) this.blob.setState('speaking');

      audio.onended = () => {
        URL.revokeObjectURL(url);
        this.currentAudio = null;
        if (this.blob) this.blob.setState('idle');
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        this.currentAudio = null;
        resolve();
      };
      audio.onpause = () => {
        if (this.stopped) {
          URL.revokeObjectURL(url);
          this.currentAudio = null;
          resolve();
        }
      };
      audio.play().catch(() => {
        this.currentAudio = null;
        resolve();
      });
    });
  },

  // --- Quiz Tracking ---

  trackQuizAnswer(userAnswer, llmResponse) {
    const lower = llmResponse.toLowerCase();
    const isCorrect = lower.includes('correct') && !lower.includes('incorrect') && !lower.includes('not correct');

    const question = this.conversationHistory.length > 2
      ? this.conversationHistory[this.conversationHistory.length - 3]?.content || ''
      : '';

    fetch(`/api/discussions/${this.currentDiscussion.id}/quiz-result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        correct: isCorrect,
        question: question,
        student_answer: userAnswer,
        correct_answer: isCorrect ? userAnswer : llmResponse.substring(0, 200),
      }),
    }).catch(console.error);

    // Update local stats immediately
    if (this.currentDiscussion) {
      const stats = this.currentDiscussion.stats || {};
      stats.total_questions = (stats.total_questions || 0) + 1;
      if (isCorrect) {
        stats.correct_answers = (stats.correct_answers || 0) + 1;
      }
      this.currentDiscussion.stats = stats;
    }

    if (!isCorrect) {
      const errorEntry = {
        question: question,
        student_answer: userAnswer,
        correct_answer: llmResponse.substring(0, 200),
      };
      this.quizErrors.push(errorEntry);
      if (this.currentDiscussion) {
        this.currentDiscussion.quiz_errors = this.currentDiscussion.quiz_errors || [];
        this.currentDiscussion.quiz_errors.push(errorEntry);
      }
    }
  },

  // --- UI ---

  addTranscriptMessage(role, text, emotions = null) {
    const content = document.getElementById('transcript-content');
    const div = document.createElement('div');
    div.className = `transcript-msg ${role}`;

    let emotionHtml = '';
    if (emotions && Object.keys(emotions).length > 0) {
      const sorted = Object.entries(emotions).sort((a, b) => b[1] - a[1]).slice(0, 2);
      emotionHtml = sorted.map(([e, v]) => {
        const emoji = { happiness: '😊', sadness: '😢', anger: '😤', fear: '😰', surprise: '😮', disgust: '😖', neutral: '😐', confused: '🤔', confident: '💪' }[e] || '🔵';
        return `<span class="emotion-badge">${emoji} ${e} ${Math.round(v * 100)}%</span>`;
      }).join(' ');
    }

    div.innerHTML = `
      <div class="msg-role">${role === 'user' ? 'You' : 'Fabula'}</div>
      <div class="msg-text">${this.formatText(text)}</div>
      ${emotionHtml}
    `;

    content.appendChild(div);
    content.scrollTop = content.scrollHeight;
  },

  formatText(text) {
    return this.escapeHtml(text)
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  },

  setBlobStatus(text) {
    document.getElementById('blob-status').textContent = text;
  },

  showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById(page === 'home' ? 'home-page' : 'discussion-page').classList.add('active');
    this.currentPage = page;
  },

  async goHome() {
    // Save study time and session log before leaving
    if (this.currentDiscussion) {
      const promises = [];

      if (this.studyStartTime) {
        const minutes = Math.round((Date.now() - this.studyStartTime) / 60000);
        if (minutes > 0) {
          promises.push(
            fetch(`/api/discussions/${this.currentDiscussion.id}/study-time`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ minutes }),
            }).catch(console.error)
          );
        }
      }

      if (this.conversationHistory.length > 0) {
        promises.push(
          fetch(`/api/discussions/${this.currentDiscussion.id}/session-log`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: this.currentMode,
              transcript: this.conversationHistory,
            }),
          }).catch(console.error)
        );
      }

      // Wait for saves to complete
      await Promise.all(promises);
    }

    this.currentDiscussion = null;
    this.currentMode = null;
    this.conversationHistory = [];
    this.studyStartTime = null;

    // Reset mode buttons
    document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById('voice-controls').classList.add('hidden');
    document.getElementById('text-controls').classList.add('hidden');
    this.hideLogsPanel();

    this.showPage('home');
    this.loadDiscussions();
  },

  showModal(id) {
    document.getElementById(id).classList.remove('hidden');
  },

  hideModal(id) {
    document.getElementById(id).classList.add('hidden');
  },

  // --- Logs Panel ---

  toggleLogsPanel() {
    const panel = document.getElementById('logs-panel');
    if (panel.classList.contains('hidden')) {
      this.showLogsPanel();
    } else {
      this.hideLogsPanel();
    }
  },

  async showLogsPanel() {
    document.getElementById('logs-panel').classList.remove('hidden');

    // Re-fetch fresh discussion data from server
    if (this.currentDiscussion) {
      try {
        const resp = await fetch(`/api/discussions/${this.currentDiscussion.id}`);
        const fresh = await resp.json();
        // Merge server data but keep client-side quiz errors too
        this.currentDiscussion.stats = fresh.stats || {};
        this.currentDiscussion.sessions = fresh.sessions || [];
        this.currentDiscussion.quiz_errors = fresh.quiz_errors || [];
        this.currentDiscussion.quiz_unlocked = fresh.quiz_unlocked || false;

        // Also include any client-side errors not yet persisted
        const serverErrorCount = this.currentDiscussion.quiz_errors.length;
        const localExtras = this.quizErrors.slice(serverErrorCount);
        if (localExtras.length > 0) {
          this.currentDiscussion.quiz_errors.push(...localExtras);
        }
      } catch (e) {
        console.error('Failed to refresh discussion data:', e);
      }
    }

    this.renderStats();
    this.renderSessionLogs();
    this.renderErrorLogs();
  },

  hideLogsPanel() {
    document.getElementById('logs-panel').classList.add('hidden');
  },

  renderStats() {
    const stats = this.currentDiscussion?.stats || {};
    const total = stats.total_questions || 0;
    const correct = stats.correct_answers || 0;
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;

    document.getElementById('accuracy-display').innerHTML = `
      <span class="stat-number">${total > 0 ? accuracy + '%' : '--'}</span>
      <span class="stat-label">${total > 0 ? `${correct}/${total} correct` : 'No quizzes yet'}</span>
    `;

    this.renderStudyChart(stats.study_time || {});
  },

  renderStudyChart(studyTime) {
    const canvas = document.getElementById('study-chart');
    const ctx = canvas.getContext('2d');

    // Wait a frame so the panel is visible and has dimensions
    requestAnimationFrame(() => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.offsetWidth || 340;
      const h = canvas.offsetHeight || 160;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);

      // Last 7 days
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().split('T')[0];
        days.push({
          label: d.toLocaleDateString('en', { weekday: 'short' }),
          value: studyTime[key] || 0,
        });
      }

      const maxVal = Math.max(...days.map(d => d.value), 1);
      const barWidth = (w - 60) / 7;
      const chartH = h - 40;

      ctx.clearRect(0, 0, w, h);

      days.forEach((day, i) => {
        const x = 30 + i * barWidth + barWidth * 0.2;
        const barW = barWidth * 0.6;
        const barH = Math.max((day.value / maxVal) * chartH, 2);
        const y = chartH - barH + 10;

        ctx.fillStyle = day.value > 0 ? '#7c3aed' : '#e8e3dc';
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, y, barW, barH, 4);
        } else {
          ctx.rect(x, y, barW, barH);
        }
        ctx.fill();

        ctx.fillStyle = '#7a7a7a';
        ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(day.label, x + barW / 2, h - 5);

        if (day.value > 0) {
          ctx.fillStyle = '#2c2c2c';
          ctx.fillText(day.value + 'm', x + barW / 2, y - 5);
        }
      });
    });
  },

  renderSessionLogs() {
    const container = document.getElementById('session-logs');
    const sessions = this.currentDiscussion?.sessions || [];

    if (sessions.length === 0) {
      container.innerHTML = '<p class="hint">No past sessions.</p>';
      return;
    }

    container.innerHTML = sessions.slice().reverse().slice(0, 20).map(s => {
      const modeNames = {
        quiz_me: 'Quiz', active_recall: 'Recall', explain: 'Explain',
        doubt: 'Doubt', glossary: 'Glossary', recap_errors: 'Recap',
      };
      const msgCount = s.transcript?.length || 0;
      const time = new Date(s.timestamp).toLocaleString();
      return `
        <div class="log-item">
          <div class="log-meta">${modeNames[s.mode] || s.mode} &middot; ${time} &middot; ${msgCount} messages</div>
        </div>
      `;
    }).join('');
  },

  renderErrorLogs() {
    const container = document.getElementById('error-logs');
    const errors = this.currentDiscussion?.quiz_errors || [];

    if (errors.length === 0) {
      container.innerHTML = '<p class="hint">No quiz errors recorded.</p>';
      return;
    }

    container.innerHTML = errors.slice().reverse().slice(0, 20).map(e => `
      <div class="error-item">
        <div class="error-q">${this.escapeHtml(e.question || 'Question not recorded')}</div>
        <div class="error-detail">Your answer: ${this.escapeHtml(e.student_answer || '—')}</div>
      </div>
    `).join('');
  },

  // --- Helpers ---

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },

  toggleDarkMode() {
    document.body.classList.toggle('dark');
    const isDark = document.body.classList.contains('dark');
    localStorage.setItem('fabula_dark_mode', isDark);
    this.updateDarkModeIcon();
  },

  updateDarkModeIcon() {
    const btn = document.getElementById('btn-dark-mode');
    if (!btn) return;
    const isDark = document.body.classList.contains('dark');
    btn.querySelector('.material-icons').textContent = isDark ? 'light_mode' : 'dark_mode';
  },
};

document.addEventListener('DOMContentLoaded', () => app.init());
