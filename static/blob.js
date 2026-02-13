class BlobVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = 'idle';
    this.active = false;
    this.audioLevel = 0;
    this.targetAudioLevel = 0;
    this.time = 0;
    this.breathPhase = 0;

    // 9 main shapes - saturated colors
    this.shapes = [
      { type: 'circle',    color: '#0070f0', pastel: '#80b8f8', angle: 0, main: true },
      { type: 'rectangle', color: '#00a050', pastel: '#70d8a0', angle: 0, main: true },
      { type: 'sunburst',  color: '#f0a000', pastel: '#f8d070', angle: 0, main: true },
      { type: 'star',      color: '#f0a000', pastel: '#f8d070', angle: 0, main: true },
      { type: 'flower',    color: '#f01020', pastel: '#f88090', angle: 0, main: true },
      { type: 'triangle',  color: '#f06090', pastel: '#f8b0c8', angle: 0, main: true },
      { type: 'oval',      color: '#00a050', pastel: '#70d8a0', angle: 0, main: true },
      { type: 'badge',     color: '#0070f0', pastel: '#80b8f8', angle: 0, main: true },
      { type: 'diamond',   color: '#f0a000', pastel: '#f8d070', angle: 0, main: true },
    ];

    // 9 smaller gap shapes (placed between each main shape)
    this.gapShapes = [
      { type: 'diamond',   color: '#e84040', pastel: '#f0a0a0', angle: 0 },
      { type: 'circle',    color: '#f0a000', pastel: '#f8d888', angle: 0 },
      { type: 'triangle',  color: '#00a050', pastel: '#88d8b0', angle: 0 },
      { type: 'star',      color: '#0070f0', pastel: '#90c0f8', angle: 0 },
      { type: 'oval',      color: '#f06090', pastel: '#f8b8d0', angle: 0 },
      { type: 'rectangle', color: '#f0a000', pastel: '#f8d888', angle: 0 },
      { type: 'badge',     color: '#00a050', pastel: '#88d8b0', angle: 0 },
      { type: 'flower',    color: '#e84040', pastel: '#f0a0a0', angle: 0 },
      { type: 'circle',    color: '#0070f0', pastel: '#90c0f8', angle: 0 },
    ];

    this.resize();
    this.animate();
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(dpr, dpr);
    this.w = rect.width;
    this.h = rect.height;
    this.cx = this.w / 2;
    this.cy = this.h / 2;
    this.orbitRadius = Math.min(this.w, this.h) * 0.28;
    this.shapeSize = Math.min(this.w, this.h) * 0.065;
  }

  setState(state) { this.state = state; }
  setActive(active) { this.active = active; }
  setAudioLevel(level) { this.targetAudioLevel = Math.min(level * 3, 1); }

  getShapeColor(shape) {
    return this.active ? shape.color : shape.pastel;
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    // Only rotate orbit during speaking (TTS active)
    let rotSpeed, bounce, selfSpin;
    switch (this.state) {
      case 'listening':
        rotSpeed = 0;
        bounce = this.audioLevel * 18;
        selfSpin = 0;
        break;
      case 'thinking':
        this.breathPhase += 0.025;
        rotSpeed = 0;
        bounce = Math.sin(this.breathPhase) * 6;
        selfSpin = 0;
        break;
      case 'speaking':
        rotSpeed = 0.012;
        bounce = 4 + this.audioLevel * 12;
        selfSpin = 0.03;
        break;
      default: // idle
        rotSpeed = 0;
        bounce = 0;
        selfSpin = 0;
    }

    // Center glow
    const glowAlpha = this.active ? 0.08 : 0.04;
    const grad = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, this.orbitRadius * 1.6);
    grad.addColorStop(0, `rgba(124, 58, 237, ${glowAlpha})`);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, this.orbitRadius * 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Faint orbit ring
    ctx.strokeStyle = this.active ? 'rgba(124, 58, 237, 0.08)' : 'rgba(180, 160, 220, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, this.orbitRadius, 0, Math.PI * 2);
    ctx.stroke();

    const count = this.shapes.length;
    const totalSlots = count * 2; // main + gap interleaved
    const slotAngle = (Math.PI * 2) / totalSlots;

    // Draw gap shapes first (behind main shapes)
    for (let i = 0; i < this.gapShapes.length; i++) {
      const shape = this.gapShapes[i];
      const baseAngle = (i * 2 + 1) * slotAngle + this.time * rotSpeed;

      const wobble = Math.sin(this.time * 0.018 + i * 2.1) * bounce * 0.7;
      const r = this.orbitRadius + wobble;

      const x = this.cx + Math.cos(baseAngle) * r;
      const y = this.cy + Math.sin(baseAngle) * r;

      shape.angle += selfSpin * 1.3;

      const size = this.shapeSize * 0.5 * (1 + Math.sin(this.time * 0.025 + i * 1.3) * 0.1);
      const col = this.getShapeColor(shape);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(shape.angle);
      ctx.globalAlpha = 0.85;
      ctx.shadowColor = col;
      ctx.shadowBlur = this.active ? 6 : 2;
      this.drawShape(ctx, shape.type, size, col);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // Draw main shapes (on top)
    for (let i = 0; i < count; i++) {
      const shape = this.shapes[i];
      const baseAngle = (i * 2) * slotAngle + this.time * rotSpeed;

      const wobble = Math.sin(this.time * 0.015 + i * 1.7) * bounce;
      const r = this.orbitRadius + wobble;

      const x = this.cx + Math.cos(baseAngle) * r;
      const y = this.cy + Math.sin(baseAngle) * r;

      shape.angle += selfSpin;

      const size = this.shapeSize * (1 + Math.sin(this.time * 0.02 + i) * 0.08);
      const col = this.getShapeColor(shape);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(shape.angle);
      ctx.shadowColor = col;
      ctx.shadowBlur = this.active ? 12 : 5;
      this.drawShape(ctx, shape.type, size, col);
      ctx.shadowBlur = 0;
      ctx.restore();
    }
  }

  drawShape(ctx, type, s, color) {
    ctx.fillStyle = color;
    ctx.beginPath();

    switch (type) {
      case 'circle':
        ctx.arc(0, 0, s, 0, Math.PI * 2);
        ctx.fill();
        break;

      case 'rectangle':
        ctx.fillRect(-s * 1.3, -s * 0.7, s * 2.6, s * 1.4);
        break;

      case 'sunburst':
        this.drawSunburst(ctx, s, color);
        break;

      case 'star':
        this.drawStar(ctx, s, 5);
        ctx.fill();
        break;

      case 'flower':
        this.drawFlower(ctx, s, color);
        break;

      case 'triangle':
        ctx.moveTo(0, -s);
        ctx.lineTo(s, s * 0.8);
        ctx.lineTo(-s, s * 0.8);
        ctx.closePath();
        ctx.fill();
        break;

      case 'oval':
        ctx.ellipse(0, 0, s * 0.75, s, 0, 0, Math.PI * 2);
        ctx.fill();
        break;

      case 'badge':
        this.drawBadge(ctx, s, color);
        break;

      case 'diamond':
        ctx.moveTo(0, -s);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        ctx.fill();
        break;
    }
  }

  drawSunburst(ctx, s, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, s * 0.1);
    ctx.lineCap = 'round';
    const rays = 16;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2;
      const inner = s * 0.25;
      const outer = s * 1.1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    // Center dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  drawStar(ctx, s, points) {
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? s : s * 0.45;
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  drawFlower(ctx, s, color) {
    // Scalloped cloud shape - overlapping circles
    ctx.fillStyle = color;
    const petals = 6;
    const petalR = s * 0.55;
    const centerDist = s * 0.45;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * centerDist, Math.sin(a) * centerDist, petalR, 0, Math.PI * 2);
      ctx.fill();
    }
    // Center fill
    ctx.beginPath();
    ctx.arc(0, 0, centerDist, 0, Math.PI * 2);
    ctx.fill();
  }

  drawBadge(ctx, s, color) {
    // Spiky starburst badge
    ctx.fillStyle = color;
    ctx.beginPath();
    const spikes = 14;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? s * 1.1 : s * 0.7;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  animate() {
    this.time++;
    this.audioLevel += (this.targetAudioLevel - this.audioLevel) * 0.15;
    this.draw();
    requestAnimationFrame(() => this.animate());
  }
}
